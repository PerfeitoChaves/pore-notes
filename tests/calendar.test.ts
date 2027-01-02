import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer, type ViteDevServer } from 'vite';
import type { CalItem } from '../src/lib/calendar.ts';

// These modules import each other without extensions, as the app's bundler allows.
let vite: ViteDevServer;
let cal: typeof import('../src/lib/calendar.ts');
let ics: typeof import('../src/lib/ics.ts');
let pages: typeof import('../src/lib/pageTypes.ts');

before(async () => {
  vite = await createServer({
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  cal = await vite.ssrLoadModule('/src/lib/calendar.ts') as typeof cal;
  ics = await vite.ssrLoadModule('/src/lib/ics.ts') as typeof ics;
  pages = await vite.ssrLoadModule('/src/lib/pageTypes.ts') as typeof pages;
});
after(() => vite.close());

// 2026-01-05 is a Monday.
const weekly = (days: number[], extra: Partial<CalItem> = {}): CalItem => ({
  ...cal.createCalItem({ date: '2026-01-05', title: 'Aula', allDay: false, start: '10:00', end: '11:00' }),
  id: 's',
  repeat: { freq: 'weekly', interval: 1, byWeekday: days },
  ...extra,
});
const dates = (items: CalItem[], from = '2026-01-01', to = '2026-01-31') =>
  items
    .flatMap((i) =>
      cal
        .expandRepeat(i.date, i.repeat!, from, to)
        .filter((d) => !i.exdates?.includes(d))
        .map((d) => cal.resolveOccurrence(i, d).date),
    )
    .sort();
const move = (item: CalItem, from: string, to: string, scope: 'all' | 'following' | 'one') =>
  cal.editRecurring([item], 's', from, { ...cal.resolveOccurrence(item, from), date: to }, scope);

describe('repeating events', () => {
  it('moves every Monday to Tuesday, with deleted days and the end date', () => {
    const item = weekly([1], {
      exdates: ['2026-01-12'],
      repeat: { freq: 'weekly', interval: 1, byWeekday: [1], until: '2026-01-26' },
    });
    assert.deepEqual(dates(move(item, '2026-01-19', '2026-01-20', 'all')), ['2026-01-06', '2026-01-20', '2026-01-27']);
  });

  it('moves this and the following ones only', () => {
    assert.deepEqual(dates(move(weekly([1]), '2026-01-19', '2026-01-21', 'following')), [
      '2026-01-05', '2026-01-12', '2026-01-21', '2026-01-28',
    ]);
  });

  it('moves one day of a Monday-Wednesday series and leaves the other', () => {
    assert.deepEqual(dates(move(weekly([1, 3]), '2026-01-14', '2026-01-15', 'all'), '2026-01-01', '2026-01-17'), [
      '2026-01-05', '2026-01-08', '2026-01-12', '2026-01-15',
    ]);
    assert.deepEqual(dates(move(weekly([1, 3]), '2026-01-05', '2026-01-09', 'all'), '2026-01-01', '2026-01-17'), [
      '2026-01-07', '2026-01-09', '2026-01-14', '2026-01-16',
    ]);
  });

  it('keeps deleted days when only the end of the series changes', () => {
    const item = weekly([1], { exdates: ['2026-01-12'] });
    const edited = { ...item, repeat: { ...item.repeat!, until: '2026-01-20' } };
    assert.deepEqual(dates(cal.editRecurring([item], 's', '2026-01-05', edited, 'all')), ['2026-01-05', '2026-01-19']);
  });

  it('does not spread a day moved on its own to the whole series', () => {
    const [item] = move(weekly([1]), '2026-01-12', '2026-01-14', 'one');
    const edited = { ...cal.resolveOccurrence(item, '2026-01-12'), title: 'Prova' };
    const next = cal.editRecurring([item], 's', '2026-01-12', edited, 'all');
    assert.equal(next[0].title, 'Prova');
    assert.deepEqual(dates(next), ['2026-01-05', '2026-01-14', '2026-01-19', '2026-01-26']);
  });

  it('still counts occurrences when the series is split', () => {
    const item = weekly([1], { repeat: { freq: 'weekly', interval: 1, byWeekday: [1], count: 4 } });
    assert.equal(dates(move(item, '2026-01-19', '2026-01-20', 'following'), '2026-01-01', '2026-12-31').length, 4);
  });
});

describe('reminders and summary', () => {
  const note = (items: CalItem[]) =>
    ({
      id: 'n', title: 'Cal', pageType: 'calendar', createdAt: 0, updatedAt: 0, pinned: false,
      content: JSON.stringify({ ...cal.createDefaultCalendarData(), items }),
    }) as unknown as import('../src/types/note.ts').Note;
  const due = (item: CalItem, day: string) =>
    cal.dueReminders([note([item])], new Set(), new Date(`${day}T00:00:00`).getTime(), new Date(`${day}T23:59:00`).getTime());

  it('rings three weeks ahead, and again when the event changes time', () => {
    const item = { ...weekly([1]), repeat: undefined, date: '2026-01-26', reminders: [21 * 1440] };
    const [first] = due(item, '2026-01-05');
    assert.ok(first);
    const [again] = due({ ...item, start: '15:00', end: '16:00' }, '2026-01-05');
    assert.notEqual(first.key, again.key);
  });

  it('names the event that really comes next', () => {
    const today = cal.todayIso();
    const ended = weekly([1], { title: 'Acabou', repeat: { freq: 'weekly', interval: 1, byWeekday: [1], until: '2026-01-12' }, date: '2025-12-01' });
    const soon = { ...weekly([1]), id: 'x', repeat: undefined, title: 'Dentista', date: cal.addDays(today, 1) };
    const yearly = { ...weekly([1]), id: 'y', title: 'Longe', date: cal.addDays(today, -300), repeat: { freq: 'yearly' as const, interval: 1 } };
    assert.match(cal.getCalendarExcerpt(note([ended, yearly, soon]).content), /próximo: Dentista$/);
  });
});

describe('calendar files', () => {
  it('keeps apart lone occurrences that share the UID of a missing series', () => {
    const event = (day: string) =>
      `BEGIN:VEVENT\r\nUID:a@x\r\nRECURRENCE-ID:202601${day}T100000\r\nDTSTART:202601${day}T100000\r\nSUMMARY:Dia ${day}\r\nEND:VEVENT\r\n`;
    const text = `BEGIN:VCALENDAR\r\n${event('05')}${event('12')}END:VCALENDAR\r\n`;
    const once = ics.parseIcs(text, 'c').items;
    const twice = cal.replaceCalendarItems(once, ics.parseIcs(text, 'c').items, 'c');
    assert.equal(new Set(twice.map((i) => i.id)).size, 2);
    const merged = ics.mergeImported(once, ics.parseIcs(text, 'c').items, 'c');
    assert.deepEqual(merged.items.map((i) => i.title).sort(), ['Dia 05', 'Dia 12']);
  });
});

describe('CSV into a database', () => {
  const table = (csv: string) => {
    const data = pages.importCsvIntoDatabase(csv)!;
    return { types: data.columns.map((c) => c.type), rows: data.rows.map((r) => data.columns.map((c) => r.cells[c.id])) };
  };

  it('returns nothing for an empty file instead of sample rows', () => {
    assert.equal(pages.importCsvIntoDatabase(' \r\n'), null);
  });

  it('reads what Excel in Portuguese writes', () => {
    const bytes = new Uint8Array([...'Descri\u00e7\u00e3o;Valor;Dia\r\nP\u00e3o;1.234,50;31/01/2026\r\n'].map((c) => c.charCodeAt(0)));
    const text = pages.decodeCsvBytes(bytes);
    assert.match(text, /^Descrição;/);
    assert.deepEqual(table(text), { types: ['title', 'number', 'date'], rows: [['Pão', 1234.5, '2026-01-31']] });
  });

  it('keeps leading zeros, long codes and impossible dates as text', () => {
    assert.deepEqual(table('n,cep,codigo,dia\na,01310,12345678901234567,31/02/2026'), {
      types: ['title', 'text', 'text', 'text'],
      rows: [['a', '01310', '12345678901234567', '31/02/2026']],
    });
  });

  it('still reads plain comma files with a semicolon inside a value', () => {
    assert.deepEqual(table('n,obs\na,"x; y; z"').rows, [['a', 'x; y; z']]);
  });
});

describe('an event that ends after midnight', () => {
  const party = () => cal.createCalItem({ date: '2026-12-31', title: 'Virada', start: '22:00', end: '02:00' });

  it('keeps the end it was given', () => {
    const data = { ...cal.createDefaultCalendarData(), items: [party()] };
    const item = cal.parseCalendarData(cal.serializeCalendarData(data)).items[0];
    assert.equal(item.end, '02:00');
    assert.equal(cal.timedLength('22:00', '02:00'), 240);
    assert.equal(cal.timedLength('09:00', '10:30'), 90);
  });

  it('is drawn down to the end of its day', () => {
    const data = { ...cal.createDefaultCalendarData(), items: [party()] };
    const sources = [{ id: 'native:principal', kind: 'native' as const, name: '', color: '#000000', hidden: false, calendarId: 'principal' }];
    const [placed] = cal.layoutTimedDay(cal.collectOccurrences(data, sources, [], '2026-12-31', '2026-12-31'));
    assert.deepEqual([placed.startMin, placed.endMin], [22 * 60, 24 * 60]);
  });

  it('goes to other calendars and back with the same end', () => {
    const data = { ...cal.createDefaultCalendarData(), items: [party()] };
    const text = ics.exportIcs(data);
    assert.match(text, /DTEND[^\r\n]*20270101T020000/);
    const back = ics.parseIcs(text, 'c').items[0];
    assert.deepEqual([back.date, back.start, back.end, back.endDate], ['2026-12-31', '22:00', '02:00', undefined]);
  });
});

describe('a task made from outside the calendar', () => {
  const task = { title: 'Responder a Bia', date: '2027-01-12', link: 'https://mail.google.com/mail/#all/t1' };

  it('goes in with the rest, for the whole day', () => {
    const before = cal.serializeCalendarData({ ...cal.parseCalendarData(''), items: [cal.createCalItem({ date: '2027-01-10', title: 'Já estava' })] });
    const { content, itemId } = cal.addTaskToContent(before, task);
    const items = cal.parseCalendarData(content).items;
    assert.deepEqual(items.map((i) => i.title), ['Já estava', 'Responder a Bia']);
    const made = items[1];
    assert.deepEqual([made.id, made.kind, made.allDay, made.date, made.link], [itemId, 'task', true, task.date, task.link]);
  });

  it('goes to a calendar that is the person\'s own', () => {
    const data = cal.parseCalendarData('');
    const followed = { id: 'google-1', name: 'Trabalho', color: '#d50000', google: 'trabalho@exemplo.com' };
    const mine = { id: 'meu', name: 'Meu', color: '#1a73e8' };
    const at = (calendars: unknown[], hiddenSources: string[] = []) => {
      const raw = JSON.stringify({ ...data, calendars, settings: { ...data.settings, hiddenSources } });
      const { content, itemId } = cal.addTaskToContent(raw, task);
      return cal.parseCalendarData(content).items.find((i) => i.id === itemId)?.calendarId;
    };
    const principal = data.calendars[0];
    assert.equal(at([followed, principal, mine]), principal.id);
    // Where it will be seen.
    assert.equal(at([principal, followed, mine], [`native:${principal.id}`]), 'meu');
    assert.equal(at([principal, followed], [`native:${principal.id}`]), principal.id);
  });
});
