// What the Google calendar tells, as items of the calendar page. Google's side is written here as its
// API answers it: repetitions as RRULE, each changed day as an event of its own, ends that do not count.
process.env.TZ = 'America/Sao_Paulo';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createServer, type ViteDevServer } from 'vite';
import type { GoogleEvent } from '../src/lib/googleEvents.ts';

let vite: ViteDevServer;
let cal: typeof import('../src/lib/calendar.ts');
let google: typeof import('../src/lib/googleEvents.ts');
let mirror: typeof import('../src/lib/calendarMirror.ts');

before(async () => {
  vite = await createServer({
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  cal = await vite.ssrLoadModule('/src/lib/calendar.ts') as typeof cal;
  google = await vite.ssrLoadModule('/src/lib/googleEvents.ts') as typeof google;
  mirror = await vite.ssrLoadModule('/src/lib/calendarMirror.ts') as typeof mirror;
});
after(() => vite.close());
beforeEach(() => mirror.setMirror(new Map()));

const MINE = { id: 'ana@exemplo.com', name: 'Ana', color: '#9fe1e7' };
const WORK = { id: 'time@group.calendar.google.com', name: 'Equipe', color: '#0b8043' };

const at = (dateTime: string) => ({ dateTime, timeZone: 'America/Sao_Paulo' });
const event = (over: Partial<GoogleEvent> = {}): GoogleEvent => ({
  id: 'e1',
  status: 'confirmed',
  summary: 'Dentista',
  start: at('2027-01-05T10:00:00-03:00'),
  end: at('2027-01-05T11:30:00-03:00'),
  updated: '2027-01-02T12:00:00.000Z',
  ...over,
});

/** A page that follows `MINE`, in a device that read these events from it. */
const pageWith = (events: GoogleEvent[]) => {
  mirror.setMirror(new Map([[MINE.id, google.itemsFromGoogle(events, MINE.id)]]));
  return mirror.withMirror(google.followGoogle(cal.createDefaultCalendarData(), [MINE]));
};
/** What is on the screen, day by day. */
const shown = (events: GoogleEvent[], from = '2027-01-01', to = '2027-01-31') => {
  const data = pageWith(events);
  const page = { id: 'p', content: '' } as Parameters<typeof cal.listSources>[0];
  const sources = cal.listSources(page, data, [], new Set()).filter((s) => s.kind === 'native');
  return cal.collectOccurrences(data, sources, [], from, to)
    .map((o) => `${o.date} ${o.allDay ? 'dia todo' : `${o.start}-${o.end}`} ${o.title}`)
    .sort();
};

describe('events of the Google calendar', () => {
  it('come with the time of this device, whatever zone they were made in', () => {
    assert.deepEqual(shown([event()]), ['2027-01-05 10:00-11:30 Dentista']);
    assert.deepEqual(shown([event({
      start: { dateTime: '2027-01-06T01:00:00Z', timeZone: 'UTC' }, end: { dateTime: '2027-01-06T02:00:00Z', timeZone: 'UTC' },
    })]), ['2027-01-05 22:00-23:00 Dentista']);
  });

  it('last the whole day, and as many days as they have', () => {
    const [item] = pageWith([event({ summary: 'Viagem', start: { date: '2027-01-08' }, end: { date: '2027-01-11' } })]).items;
    assert.deepEqual([item.allDay, item.date, item.endDate], [true, '2027-01-08', '2027-01-10']);
    const [one] = pageWith([event({ start: { date: '2027-01-08' }, end: { date: '2027-01-09' } })]).items;
    assert.equal(one.endDate, undefined);
  });

  it('repeat as there, without the days that were cancelled and with the ones that moved', () => {
    const weekly = event({
      id: 'aula', summary: 'Aula', recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270127T025959Z'],
      start: at('2027-01-05T19:00:00-03:00'), end: at('2027-01-05T20:00:00-03:00'),
    });
    const day = (date: string, over: Partial<GoogleEvent>) => event({
      id: `aula_${date}`, recurringEventId: 'aula', originalStartTime: at(`${date}T19:00:00-03:00`), ...over,
    });
    assert.deepEqual(shown([
      weekly,
      day('2027-01-12', { status: 'cancelled', summary: undefined, start: undefined, end: undefined }),
      day('2027-01-19', { summary: 'Aula (prova)', start: at('2027-01-20T08:00:00-03:00'), end: at('2027-01-20T09:00:00-03:00') }),
    ]), ['2027-01-05 19:00-20:00 Aula', '2027-01-20 08:00-09:00 Aula (prova)', '2027-01-26 19:00-20:00 Aula']);
  });

  it('fall on the day that it is here, when they were made on the other side of midnight', () => {
    const start = { dateTime: '2027-01-04T22:00:00-05:00', timeZone: 'America/New_York' };
    const end = { dateTime: '2027-01-04T23:00:00-05:00', timeZone: 'America/New_York' };
    assert.deepEqual(shown([event({ summary: 'Call', start, end, recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=3'] })]),
      ['2027-01-05 00:00-01:00 Call', '2027-01-07 00:00-01:00 Call', '2027-01-12 00:00-01:00 Call']);
  });

  it('stay when they are one day of a series that did not come', () => {
    assert.deepEqual(shown([event({ id: 'x_1', recurringEventId: 'x', originalStartTime: at('2027-01-04T10:00:00-03:00') })]),
      ['2027-01-05 10:00-11:30 Dentista']);
  });

  it('leave out what the person declined, and where they work from', () => {
    assert.deepEqual(shown([
      event({ id: 'a', attendees: [{ self: true, responseStatus: 'declined' }] }),
      event({ id: 'b', summary: 'Casa', eventType: 'workingLocation' }),
      event({ id: 'c', status: 'cancelled' }),
      event({ id: 'd', attendees: [{ self: true, responseStatus: 'accepted' }] }),
    ]), ['2027-01-05 10:00-11:30 Dentista']);
    // One day of a series too.
    assert.deepEqual(shown([
      event({ id: 's', recurrence: ['RRULE:FREQ=DAILY;COUNT=3'] }),
      event({ id: 's_2', recurringEventId: 's', originalStartTime: at('2027-01-06T10:00:00-03:00'), attendees: [{ self: true, responseStatus: 'declined' }] }),
    ]), ['2027-01-05 10:00-11:30 Dentista', '2027-01-07 10:00-11:30 Dentista']);
  });

  it('bring the place, the text without its markup, the call and the page at Google', () => {
    const [item] = pageWith([event({
      location: 'Rua A, 10; sala 2',
      description: 'Levar:<br><ul><li>exame</li><li>R&amp;D &lt;novo&gt;</li></ul><a href="https://exemplo.com/x">ficha</a>&nbsp;ok',
      hangoutLink: 'https://meet.google.com/abc-defg-hij',
      htmlLink: 'https://www.google.com/calendar/event?eid=abc',
    })]).items;
    assert.equal(item.location, 'Rua A, 10; sala 2');
    assert.equal(item.notes, 'Levar:\n• exame\n• R&D <novo>\nficha (https://exemplo.com/x) ok');
    assert.equal(item.link, 'https://meet.google.com/abc-defg-hij');
    assert.equal(item.origin, 'https://www.google.com/calendar/event?eid=abc');
    // Signs of the text stay, and a tag cut in two does not come back whole.
    const [odd] = pageWith([event({ description: '2 < 3 e 5 > 4, <scr<b>ipt>x</script><A class="l" HREF="https://exemplo.com/?a=1&amp;b=2">veja</A> e 1 <b' })]).items;
    assert.equal(odd.notes, '2 < 3 e 5 > 4, ipt>xveja (https://exemplo.com/?a=1&b=2) e 1 <b');
    const [zoom] = pageWith([event({
      conferenceData: { entryPoints: [{ entryPointType: 'phone', uri: 'tel:+55' }, { entryPointType: 'video', uri: 'https://zoom.us/j/1' }] },
    })]).items;
    assert.equal(zoom.link, 'https://zoom.us/j/1');
  });

  it('only lead to a page of Google', () => {
    for (const htmlLink of ['javascript:alert(1)', 'https://www.google.com.exemplo.com/calendar/event?eid=1']) {
      assert.equal(pageWith([event({ htmlLink })]).items[0].origin, undefined);
    }
  });

  it('do not slip anything else in through the text', () => {
    const items = pageWith([event({ summary: 'Oi\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:outro', location: 'a\nUID:b' })]).items;
    assert.equal(items.length, 1);
    assert.match(items[0].title, /^Oi\s+END:VEVENT/);
  });
});

describe('a page that follows Google calendars', () => {
  /** How many calendars a new page has of its own. */
  const OWN = 2;

  it('takes the ones that were chosen, to read, with their name and colour', () => {
    const data = google.followGoogle(cal.createDefaultCalendarData(), [MINE, WORK]);
    assert.deepEqual(data.calendars.slice(OWN).map((c) => [c.name, c.color, c.google]), [
      ['Ana', '#9fe1e7', MINE.id], ['Equipe', '#0b8043', WORK.id],
    ]);
    const page = { id: 'p', content: '' } as Parameters<typeof cal.listSources>[0];
    assert.deepEqual(cal.listSources(page, data, [], new Set()).filter((s) => s.readOnly).map((s) => s.name), ['Ana', 'Equipe']);
    assert.ok(cal.parseCalendarData(cal.serializeCalendarData(data)).calendars.some((c) => c.google === WORK.id), 'and it is kept');
  });

  it('leaves what was changed here, and lets go of what was unticked', () => {
    let data = google.followGoogle(cal.createDefaultCalendarData(), [MINE]);
    const mine = data.calendars[OWN];
    data = { ...data, calendars: data.calendars.map((c) => (c === mine ? { ...c, name: 'Minha', color: '#d93025' } : c)) };
    data = { ...data, settings: { ...data.settings, hiddenSources: [`native:${mine.id}`] } };
    const both = google.followGoogle(data, [MINE, WORK]);
    assert.deepEqual(both.calendars.map((c) => c.name), ['Pessoal', 'Trabalho', 'Minha', 'Equipe']);

    const own = cal.createCalItem({ date: '2027-01-05', title: 'Meu' });
    const none = google.followGoogle({ ...both, items: [own] }, []);
    assert.deepEqual([none.calendars.map((c) => c.name), none.items, none.settings.hiddenSources], [['Pessoal', 'Trabalho'], [own], []]);
  });

  // A page that each device wrote with what it read would be a page that two devices changed: the
  // sync would keep one of them, and what the person wrote in the other would go.
  it('does not keep the events in itself: they are read by each device', () => {
    const own = cal.createCalItem({ date: '2027-01-05', title: 'Meu' });
    const page = { ...google.followGoogle(cal.createDefaultCalendarData(), [MINE]), items: [own] };
    mirror.setMirror(new Map([[MINE.id, google.itemsFromGoogle([event()], MINE.id)], [WORK.id, google.itemsFromGoogle([event()], WORK.id)]]));
    const seen = mirror.withMirror(page);
    assert.deepEqual(seen.items.map((i) => i.title), ['Meu', 'Dentista']);
    assert.deepEqual(page.items, [own]);
    assert.equal(mirror.withMirror(cal.createDefaultCalendarData()).items.length, 0, 'only what the page follows');
  });

  it('shows in the day, in any page that follows it and has it on', () => {
    const page = google.followGoogle(cal.createDefaultCalendarData(), [MINE]);
    const day = (data: typeof page) => cal.collectCalendarPageItems(
      [{ id: 'p', title: 'Calendário', pageType: 'calendar', content: cal.serializeCalendarData(data) } as Parameters<typeof cal.collectCalendarPageItems>[0][0]],
      new Set(), '2027-01-05', '2027-01-05',
    ).map((i) => `${i.start} ${i.title}`);
    mirror.setMirror(new Map([[MINE.id, google.itemsFromGoogle([event()], MINE.id)]]));
    assert.deepEqual(day(page), ['10:00 Dentista']);
    assert.deepEqual(day({ ...page, settings: { ...page.settings, hiddenSources: [`native:${page.calendars[OWN].id}`] } }), []);
  });

  it('keeps each event under the same name from one reading to the next', () => {
    const ids = (events: GoogleEvent[]) => google.itemsFromGoogle(events, MINE.id).map((i) => `${i.title} ${i.id}`).sort();
    const two = [event(), event({ id: 'e2', summary: 'Mercado' })];
    assert.deepEqual(ids(two), ids([...two].reverse()));
    assert.equal(new Set(ids(two)).size, 2);
  });
});
