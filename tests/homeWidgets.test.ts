import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { createServer, type ViteDevServer } from 'vite';
import type { WidgetEntry, WidgetPacket } from '../src/lib/homeWidgets.ts';
import type { FinanceItem } from '../src/lib/finances.ts';
import type { Note } from '../src/types/note.ts';
import { SAMPLE_TODAY, sampleNotes } from './fixtures/widgetSample.ts';

// These modules import each other without extensions, as the app's bundler allows.
let vite: ViteDevServer;
let widgets: typeof import('../src/lib/homeWidgets.ts');
let fin: typeof import('../src/lib/finances.ts');
let events: typeof import('../src/lib/events.ts');
let cal: typeof import('../src/lib/calendar.ts');
let badge: typeof import('../src/lib/financeBadge.ts');

before(async () => {
  vite = await createServer({
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  widgets = await vite.ssrLoadModule('/src/lib/homeWidgets.ts') as typeof widgets;
  fin = await vite.ssrLoadModule('/src/lib/finances.ts') as typeof fin;
  events = await vite.ssrLoadModule('/src/lib/events.ts') as typeof events;
  cal = await vite.ssrLoadModule('/src/lib/calendar.ts') as typeof cal;
  badge = await vite.ssrLoadModule('/src/lib/financeBadge.ts') as typeof badge;
});
after(() => vite.close());

// 2027-01-01 is a Friday.
const TODAY = '2027-01-01';

const page = (id: string, pageType: Note['pageType'], content: string, extra: Partial<Note> = {}): Note => ({
  id, pageType, content, title: id, pinned: false, createdAt: 1, updatedAt: 1, ...extra,
} as Note);

const agenda = (extra: Partial<Note> = {}) => page('agenda', 'agenda', JSON.stringify({
  events: [
    { id: 'a1', date: TODAY, startTime: '14:00', title: 'Reunião', tag: 'Foco', done: false },
    { id: 'a2', date: TODAY, startTime: '09:00', title: 'Dentista', tag: 'Pessoal', done: false },
    { id: 'a3', date: TODAY, startTime: '07:00', title: 'Correr', tag: 'Pessoal', done: true },
    { id: 'a4', date: '2027-01-02', startTime: '10:00', title: 'Feira', tag: 'Pessoal', done: false },
  ],
}), extra);

const routine = () => page('rotina', 'routine', JSON.stringify({
  habits: [
    { id: 'h1', title: 'Beber água', pillar: 'academia', days: [] },
    { id: 'h2', title: 'Inglês', pillar: 'estudo', time: '08:00', days: [5] },
    { id: 'h3', title: 'Só sábado', pillar: 'lazer', days: [6] },
  ],
  habitLogs: {}, splits: [], activeSplitId: '', workoutLogs: [],
}));

const matrix = () => page('matriz', 'matrix', JSON.stringify({
  items: [
    { id: 'm1', quadrant: 'do', text: 'Pagar o aluguel', done: false },
    { id: 'm2', quadrant: 'do', text: 'Já feito', done: true },
    { id: 'm3', quadrant: 'schedule', text: 'Um dia', done: false },
  ],
}));

const checklist = () => page('lista', 'checklist', JSON.stringify({
  sections: [{ id: 's1', title: 'Casa', items: [
    { id: 'c1', text: 'Comprar café', done: false, indent: 0, priority: true },
    { id: 'c2', text: 'Sem pressa', done: false, indent: 0 },
  ] }],
}));

const calendar = () => {
  const data = cal.createDefaultCalendarData();
  const item = (id: string, kind: 'task' | 'event', date: string, title: string, more = {}) =>
    ({ ...cal.createCalItem({ date, title, kind, allDay: true, ...more }), id });
  return page('cal', 'calendar', cal.serializeCalendarData({
    ...data,
    items: [
      item('t1', 'task', TODAY, 'Renovar a CNH'),
      item('t2', 'task', '2026-12-29', 'Ligar pro banco'),
      item('e1', 'event', TODAY, 'Almoço', { allDay: false, start: '12:30', end: '13:30' }),
      item('r1', 'task', '2026-12-31', 'Regar as plantas', { repeat: { freq: 'daily', interval: 1 } }),
    ],
  }));
};

const item = (id: string, extra: Partial<FinanceItem>): FinanceItem => ({
  id, name: id, amountCents: 1000, kind: 'expense', cycle: 'once', category: 'outros',
  startDate: TODAY, active: true, paidDates: [], ...extra,
});
const finances = (items: FinanceItem[], extra: Partial<Note> = {}, more = {}) =>
  page('fin', 'finances', fin.serializeFinancesData({ ...fin.createDefaultFinancesData(), ...more, items }), extra);

const build = (notes: Note[], today = TODAY): WidgetPacket => widgets.buildWidgetPacket(notes, today);
const titles = (packet: WidgetPacket, day = 0) => packet.days[day].rows.map((r) => r.title);

describe('Meu Dia on the home screen', () => {
  it('goes by the clock, then what has no hour, and what is done goes last', () => {
    const packet = build([matrix(), checklist(), routine(), agenda()]);
    assert.deepEqual(titles(packet), ['Inglês', 'Dentista', 'Reunião', 'Beber água', 'Pagar o aluguel', 'Comprar café', 'Correr']);
    assert.deepEqual(packet.days[0].rows.map((r) => r.hint), ['08:00', '09:00', '14:00', 'Rotina', 'Fazer agora', 'Casa', '07:00']);
    assert.equal(packet.days[0].rows.at(-1)?.done, true);
  });

  it('brings the days ahead, so that midnight turns with the app closed', () => {
    const packet = build([agenda(), routine()]);
    assert.equal(packet.days.length, widgets.WIDGET_DAYS);
    assert.equal(packet.days[0].date, TODAY);
    assert.equal(packet.days[0].label, 'Sexta, 1 de janeiro');
    assert.equal(packet.days[1].date, '2027-01-02');
    assert.equal(packet.days[1].label, 'Sábado, 2 de janeiro');
    assert.deepEqual(titles(packet, 1), ['Feira', 'Beber água', 'Só sábado']);
  });

  it('an appointment cannot be ticked, a late task is marked, and it is late tomorrow if left today', () => {
    const packet = build([calendar()]);
    const today = packet.days[0].rows;
    assert.deepEqual(today.map((r) => [r.title, r.hint, Boolean(r.tick), Boolean(r.late)]), [
      ['Almoço', '12:30', false, false],
      ['Regar as plantas', 'Hoje', true, false],
      ['Renovar a CNH', 'Hoje', true, false],
      ['Regar as plantas', 'Atrasada', true, true],
      ['Ligar pro banco', 'Atrasada', true, true],
    ]);
    const tomorrow = packet.days[1].rows.filter((r) => r.late).map((r) => r.title);
    assert.ok(tomorrow.includes('Renovar a CNH'));
    // Left undone for two days, a daily task is late once, not once for each day.
    assert.equal(tomorrow.filter((t) => t === 'Regar as plantas').length, 1);
  });

  it('a page with a PIN never goes to the home screen, not even while it is open', () => {
    const lock = { lock: { v: 'aes-gcm', salt: '', iv: '', ciphertext: '' } } as Partial<Note>;
    const packet = build([agenda(lock), finances([item('Segredo', {})], lock)]);
    assert.deepEqual(titles(packet), []);
    assert.equal(JSON.stringify(packet).includes('Segredo'), false);
    assert.equal(packet.expense.state, 'locked');
  });

  it('what was hidden in Meu Dia, archived or thrown away stays out', () => {
    assert.deepEqual(widgets.buildWidgetPacket([routine(), agenda()], TODAY, { hidden: ['routine'] }).days[0].rows.map((r) => r.title),
      ['Dentista', 'Reunião', 'Correr']);
    assert.deepEqual(titles(build([agenda({ trashedAt: 5 }), agenda({ archived: true })])), []);
  });

  it('a page closed to edits shows its items without the box to tick', () => {
    const rows = build([agenda({ lockedEdit: true })]).days[0].rows;
    assert.equal(rows.length, 3);
    assert.ok(rows.every((r) => r.tick === undefined));
  });
});

describe('the other widgets', () => {
  it('the event is the nearest one ahead, and the day it passes the next one comes', () => {
    const event = (id: string, date: string, status = 'planejando') => page(id, 'events',
      events.serializeEventsData({ ...events.createDefaultEventsData('custom', date, TODAY), status } as never));
    const packet = build([event('Casamento', '2027-06-19'), event('Viagem', '2027-01-03'), event('Passou', '2026-12-01'), event('Feito', '2027-01-02', 'concluido')]);
    assert.deepEqual([packet.days[0].event?.title, packet.days[0].event?.big, packet.days[0].event?.unit], ['Viagem', '2', 'dias']);
    assert.deepEqual([packet.days[1].event?.big, packet.days[1].event?.unit], ['1', 'dia']);
    assert.deepEqual([packet.days[2].event?.big, packet.days[2].event?.unit], ['Hoje', '']);
    assert.equal(packet.days[3].event?.title, 'Casamento');
    assert.ok(packet.days[3].event!.ready >= 0 && packet.days[3].event!.ready <= 100);
    assert.equal(build([event('Passou', '2026-12-01')]).days[0].event, undefined);
  });

  it('the bills are the unpaid ones of the next seven days, late ones first', () => {
    const packet = build([finances([
      item('Luz', { startDate: '2026-12-30', amountCents: 5000 }),
      item('Internet', { startDate: '2027-01-04', amountCents: 9990 }),
      item('Academia', { startDate: '2027-01-06', amountCents: 12000 }),
      item('Longe', { startDate: '2027-01-20' }),
      item('Paga', { startDate: '2027-01-03', paidDates: ['2027-01-03'] }),
      item('Salário', { kind: 'income', category: 'salario', startDate: '2027-01-05' }),
    ])]);
    const { bills } = packet.days[0];
    assert.equal(fin.withPlainSpaces(bills.total), 'R$ 269,90');
    assert.deepEqual(bills.rows.map((r) => [r.name, r.when, Boolean(r.late)]), [['Luz', 'Atrasada', true], ['Internet', 'seg', false], ['Academia', 'qua', false]]);
    assert.equal(build([]).days[0].bills.rows.length, 0);
  });

  it('the bill of an event that is not in Finanças is asked for too', () => {
    const data = events.createDefaultEventsData('custom', '2027-06-19', TODAY);
    const packet = build([page('Festa', 'events', events.serializeEventsData({ ...data, vendors: [{
      id: 'v', category: 'buffet', itemName: 'Jantar', vendorName: 'Buffet Sol', status: 'contratado', quotedCents: 1, contractedCents: 1,
      payments: [{ id: 'p', label: 'Sinal', dueDate: '2027-01-02', amountCents: 40000, paid: false }],
    }] } as never))]);
    assert.deepEqual(packet.days[0].bills.rows.map((r) => r.name), ['Buffet Sol · Sinal']);
  });

  it('the balance is the line of the month, with today on it', () => {
    const packet = build([finances([
      item('Salário', { kind: 'income', category: 'salario', startDate: TODAY, amountCents: 300000, paidDates: [TODAY] }),
      item('Aluguel', { startDate: '2027-01-10', amountCents: 100000 }),
    ])]);
    const first = packet.days[0].balance!;
    assert.equal(first.points.length, 31);
    assert.equal(first.today, 0);
    assert.equal(fin.withPlainSpaces(first.amount), 'R$ 3.000,00');
    assert.equal(fin.withPlainSpaces(first.end), 'R$ 2.000,00');
    assert.equal(packet.days[9].balance?.today, 9);
    assert.ok(first.points.every((p) => p >= 0 && p <= 1000), 'the line comes ready to draw');
    assert.equal(build([]).days[0].balance, undefined);
  });

  it('the calendar of subscriptions brings six months, with what is charged on each day', () => {
    const packet = build([finances([
      item('Netflix', { kind: 'subscription', cycle: 'monthly', category: 'streaming', startDate: '2026-10-12', amountCents: 5590, autoPay: true }),
      item('Spotify', { kind: 'subscription', cycle: 'monthly', category: 'streaming', startDate: '2026-10-12', amountCents: 2190, autoPay: true }),
      item('Domínio', { kind: 'subscription', cycle: 'yearly', category: 'software', startDate: '2026-03-31', amountCents: 4000, autoPay: true }),
      item('Pausada', { kind: 'subscription', cycle: 'monthly', category: 'lazer', startDate: '2026-10-05', active: false }),
      item('Mercado', { startDate: '2027-01-12' }),
    ])]);
    assert.equal(packet.months.length, widgets.WIDGET_MONTHS);
    const [january, , march] = packet.months;
    assert.deepEqual([january.key, january.title, january.first, january.length], ['2027-01', 'Janeiro', 5, 31]);
    assert.deepEqual(january.rows.map((r) => [r.day, r.name]), [[12, 'Netflix'], [12, 'Spotify']]);
    assert.equal(fin.withPlainSpaces(january.total), 'R$ 77,80');
    assert.deepEqual(march.rows.map((r) => [r.day, r.name]), [[12, 'Netflix'], [12, 'Spotify'], [31, 'Domínio']]);
  });

  it('a charge names its icon: the same for the same tile, and enough to draw it again', () => {
    const faces = [
      item('Netflix', { category: 'streaming' }),
      item('Filmes', { icon: 'netflix', category: 'lazer', color: '#123456' }),
      item('Clube', { icon: '🍷', color: '#7A1F3D' }),
      item('Revista', { icon: 'media:med_1', category: 'educacao' }),
      item('Coisa do bairro', { category: 'software' }),
    ].map((i) => ({ i, key: badge.financeBadgeKey(i) }));
    assert.equal(faces[0].key, faces[1].key, 'a brand has one tile, whatever it is called');
    assert.equal(new Set(faces.map((f) => f.key)).size, 4);
    for (const { i, key } of faces) {
      const look = ({ brand, ...rest }: ReturnType<typeof badge.financeBadgeFace>) => ({ ...rest, brand: brand?.id, color: brand || rest.mediaId ? '' : rest.color });
      assert.deepEqual(look(badge.financeBadgeFace(badge.financeBadgeItem(key))), look(badge.financeBadgeFace(i)), key);
    }
    const [january] = build([finances([item('Netflix', { kind: 'subscription', cycle: 'monthly', startDate: '2026-10-12' })])]).months;
    assert.equal(january.rows[0].icon, faces[0].key);
  });

  it('the quick expense offers the categories most used, the accounts, and what was spent today', () => {
    const packet = build([finances([
      item('Uber', { category: 'transporte', amountCents: 1500, paidDates: [TODAY] }),
      item('99', { category: 'transporte', startDate: '2026-12-28' }),
      item('iFood', { category: 'alimentacao', startDate: '2026-12-28' }),
    ], {}, { accounts: [
      { id: 'nu', name: 'Nubank', type: 'credit', balanceCents: 0 },
      { id: 'old', name: 'Antiga', type: 'checking', balanceCents: 0, archived: true },
    ] })]);
    assert.equal(packet.expense.state, 'open');
    assert.equal(packet.expense.noteId, 'fin');
    assert.deepEqual(packet.expense.categories.slice(0, 2).map((c) => c.id), ['transporte', 'alimentacao']);
    assert.equal(packet.expense.categories.length, 9);
    assert.deepEqual(packet.expense.accounts, [{ id: 'nu', name: 'Nubank' }]);
    assert.equal(packet.days[0].spentCents, 1500);
    assert.equal(packet.days[1].spentCents, 0);
    assert.equal(build([]).expense.state, 'none');
  });

  it('the quick income offers where money comes from, the accounts that can receive it, and what came in this month', () => {
    const packet = build([finances([
      item('Site', { kind: 'income', category: 'freelance', amountCents: 50000, startDate: '2026-12-20', paidDates: ['2026-12-20'] }),
      item('Pix', { kind: 'income', category: 'reembolso', amountCents: 2000, paidDates: [TODAY] }),
      item('Salário', { kind: 'income', category: 'salario', cycle: 'monthly', amountCents: 300000, startDate: '2026-08-05', autoPay: true }),
      item('Uber', { category: 'transporte', amountCents: 1500, paidDates: [TODAY] }),
    ], {}, { accounts: [
      { id: 'nu', name: 'Nubank', type: 'checking', balanceCents: 0 },
      { id: 'roxo', name: 'Cartão', type: 'credit', balanceCents: 0 },
    ] })], TODAY);
    assert.deepEqual(packet.income.categories.map((c) => c.id), ['freelance', 'reembolso', 'salario', 'investimentos']);
    for (const c of packet.income.categories) assert.ok((c.short ?? c.label).length <= 12, `${c.label} fits under its icon`);
    assert.deepEqual(packet.income.accounts, [{ id: 'nu', name: 'Nubank' }], 'nobody is paid on a credit card');
    assert.equal(packet.days[0].earnedCents, 2000, 'not what came in last month');
    assert.deepEqual([packet.days[4].earnedCents, packet.days[5].earnedCents], [2000, 302000], 'the salary of the 5th counts when its day has passed, as in the app');
    assert.equal(packet.days[0].spentCents, 1500);
  });

  it('goes in the colours of the app only when asked to', () => {
    const look = Object.fromEntries(['canvas', 'ink'].map((name) => [name, '#123456'])) as never;
    assert.equal('theme' in build([]), false);
    assert.deepEqual(widgets.buildWidgetPacket([], TODAY, { theme: { light: look, dark: look } }).theme, { light: look, dark: look });
  });
});

it('makes what the Android tests draw (after a change: WRITE_SAMPLE=1 node --test tests/homeWidgets.test.ts)', () => {
  const file = new URL('../android/app/src/test/resources/widgets.json', import.meta.url);
  const packet = JSON.stringify(build(sampleNotes, SAMPLE_TODAY), null, 1).replaceAll('\u00a0', ' ') + '\n';
  if (process.env.WRITE_SAMPLE) writeFileSync(file, packet);
  assert.equal(packet, readFileSync(file, 'utf8').replaceAll('\r\n', '\n'));
});

describe('what was done on the home screen comes into the app', () => {
  const canWrite = (n: Note) => !n.lock && !n.lockedEdit;
  const tickOf = (notes: Note[], title: string) => {
    const row = build(notes).days[0].rows.find((r) => r.title === title);
    assert.ok(row?.tick, `${title} has nothing to tick`);
    return row.tick;
  };
  const tick = (notes: Note[], title: string, done: boolean): WidgetEntry => ({ id: `t-${title}`, kind: 'tick', tick: tickOf(notes, title), done });
  const apply = (notes: Note[], entries: WidgetEntry[]) => {
    const result = widgets.applyWidgetEntries(notes, entries, canWrite);
    return { ...result, notes: notes.map((n) => ({ ...n, content: result.contents.get(n.id) ?? n.content })) };
  };

  for (const [title, make] of [
    ['Dentista', agenda], ['Inglês', routine], ['Pagar o aluguel', matrix], ['Comprar café', checklist], ['Renovar a CNH', calendar],
  ] as const) {
    it(`ticks "${title}", once, however many times it arrives`, () => {
      const notes = [make()];
      const entry = tick(notes, title, true);
      const once = apply(notes, [entry]);
      const isDone = (list: Note[]) => {
        const row = build(list).days[0].rows.find((r) => r.title === title);
        return !row || row.done;
      };
      assert.equal(isDone(notes), false);
      assert.equal(isDone(once.notes), true);
      assert.deepEqual(once.settled, [entry.id]);
      const twice = apply(once.notes, [entry]);
      assert.equal(twice.contents.size, 0);
      assert.deepEqual(twice.settled, [entry.id]);
      assert.equal(isDone(apply(once.notes, [{ ...entry, done: false } as WidgetEntry]).notes), false);
    });
  }

  it('a repeating task is ticked only on its day', () => {
    const notes = [calendar()];
    const late = build(notes).days[0].rows.find((r) => r.title === 'Regar as plantas' && r.late)!;
    const done = apply(notes, [{ id: 'x', kind: 'tick', tick: late.tick!, done: true }]);
    assert.deepEqual(build(done.notes).days[0].rows.filter((r) => r.title === 'Regar as plantas').map((r) => Boolean(r.late)), [false]);
  });

  const expense = (extra = {}): WidgetEntry => ({
    id: 'wx_1', kind: 'expense', cents: 2590, name: 'Padaria', category: 'alimentacao', accountId: 'nu', noteId: 'fin', date: '2026-12-31', ...extra,
  });

  it('an expense goes into Finanças with its day, paid, and never twice', () => {
    const notes = [finances([], {}, { accounts: [{ id: 'nu', name: 'Nubank', type: 'credit', balanceCents: 0 }] })];
    const once = apply(notes, [expense()]);
    const [made] = fin.parseFinancesData(once.notes[0].content).items;
    assert.deepEqual(
      [made.name, made.amountCents, made.kind, made.cycle, made.category, made.startDate, made.accountId, made.paymentMethod, made.paidDates],
      ['Padaria', 2590, 'expense', 'once', 'alimentacao', '2026-12-31', 'nu', 'Nubank', ['2026-12-31']],
    );
    assert.equal(once.expenses, 1);
    const twice = apply(once.notes, [expense()]);
    assert.equal(twice.contents.size, 0);
    assert.deepEqual(twice.settled, ['wx_1']);
  });

  it('an income goes in as an income, received, in the account it fell in', () => {
    const notes = [finances([], {}, { accounts: [{ id: 'nu', name: 'Nubank', type: 'checking', balanceCents: 0 }] })];
    const income = expense({ kind: 'income', name: 'Site da padaria', cents: 50000, category: 'freelance' });
    const once = apply(notes, [income, expense({ id: 'wx_2' }), expense({ id: 'wx_3', kind: 'income', name: '', category: 'reembolso' }), expense({ id: 'wx_4', kind: 'income', name: '', category: 'lazer' })]);
    const made = new Map(fin.parseFinancesData(once.notes[0].content).items.map((i) => [i.id, i]));
    const site = made.get('wx_1')!;
    assert.deepEqual(
      [site.name, site.amountCents, site.kind, site.category, site.accountId, site.paidDates],
      ['Site da padaria', 50000, 'income', 'freelance', 'nu', ['2026-12-31']],
    );
    assert.deepEqual([made.get('wx_2')!.kind, made.get('wx_3')!.name], ['expense', 'Reembolso / Pix']);
    assert.deepEqual([made.get('wx_4')!.name, made.get('wx_4')!.category], ['Entrada', 'salario'], 'leisure is no income');
    assert.deepEqual([once.expenses, once.incomes], [1, 3]);
    assert.equal(apply(once.notes, [income]).contents.size, 0);
  });

  it('two at once both stay, and one without a name takes the name of its category', () => {
    const done = apply([finances([])], [expense(), expense({ id: 'wx_2', name: '  ', accountId: undefined })]);
    assert.deepEqual(fin.parseFinancesData(done.notes[0].content).items.map((i) => i.name).sort(), ['Alimentação', 'Padaria']);
  });

  it('with Finanças under a PIN it waits; with no Finanças at all it makes the page', () => {
    const lock = { lock: { v: 'aes-gcm', salt: '', iv: '', ciphertext: '' } } as Partial<Note>;
    const waits = apply([finances([], lock)], [expense()]);
    assert.deepEqual([waits.settled, waits.contents.size, waits.newFinances], [[], 0, undefined]);
    const makes = apply([], [expense()]);
    assert.equal(fin.parseFinancesData(makes.newFinances!).items[0].name, 'Padaria');
    assert.deepEqual(makes.settled, ['wx_1']);
  });

  it('what has no page any more, or makes no sense, is let go', () => {
    const notes = [agenda()];
    const entry = tick(notes, 'Dentista', true);
    assert.deepEqual(apply([], [entry]).settled, [entry.id]);
    const odd = apply([finances([])], [expense({ cents: 0 }), { id: 'z', kind: 'tick', tick: 'nonsense', done: true }, { id: 'y', kind: 'huh' } as never]);
    assert.deepEqual(odd.settled.sort(), ['wx_1', 'y', 'z']);
    assert.equal(odd.contents.size, 0);
  });
});
