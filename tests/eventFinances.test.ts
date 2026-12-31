import assert from 'node:assert/strict';
import test from 'node:test';
import { applyPaidChanges, findPaidChanges, postPaymentsToFinances, renameEventTable, removeEventTable, replanPayments, setPaymentPaid } from '../src/lib/eventFinances.ts';
import { collectUpcomingEvents, createDefaultEventsData, parseEventsData, serializeEventsData, type EventVendor } from '../src/lib/events.ts';
import { createDefaultFinancesData, getOccurrencesInRange, parseFinancesData, serializeFinancesData, toggleOccurrencePaid } from '../src/lib/finances.ts';
import { mediaInUse, replaceMediaIds } from '../src/lib/mediaRefs.ts';
import type { Note } from '../src/types/note.ts';

const TODAY = '2026-12-31';

function buffet(): EventVendor {
  return {
    id: 'v1', category: 'buffet', itemName: 'Jantar', vendorName: 'Buffet Sol', status: 'contratado',
    quotedCents: 100000, contractedCents: 100000,
    payments: [
      { id: 'p1', label: 'Sinal', dueDate: '2026-12-20', amountCents: 40000, paid: false },
      { id: 'p2', label: 'Resto', dueDate: '2027-01-05', amountCents: 60000, paid: false },
    ],
  } as EventVendor;
}

/** An event with its first payment already posted to Finanças. */
function posted() {
  const vendor = buffet();
  const result = postPaymentsToFinances(createDefaultFinancesData(), 'Festa', [{ vendor, payment: vendor.payments[0] }]);
  const event = { ...createDefaultEventsData('generic', '2027-01-20', TODAY), dates: [], milestones: [], vendors: [vendor] };
  vendor.payments[0] = { ...vendor.payments[0], linkedFinanceNoteId: 'fin', linkedFinanceItemId: result.links.p1 };
  return { event, vendor, finances: result.data, itemId: result.links.p1 };
}

const note = (id: string, pageType: string, content: string): Note =>
  ({ id, title: id, pageType, content, createdAt: 1, updatedAt: 1 }) as Note;

test('a payment posted to Finanças is asked for only there on Meu Dia', () => {
  const { event, finances } = posted();
  const party = note('party', 'events', serializeEventsData(event));
  const payments = (notes: Note[]) =>
    collectUpcomingEvents(notes, new Set(), TODAY).entries.filter((e) => e.kind === 'payment').map((e) => e.title);
  assert.deepEqual(payments([party, note('fin', 'finances', serializeFinancesData(finances))]), ['Buffet Sol · Resto']);
  // Deleted from Finanças, or in a page that is locked, it is still a bill of the event.
  assert.equal(payments([party, note('fin', 'finances', serializeFinancesData(createDefaultFinancesData()))]).length, 2);
  assert.equal(payments([party]).length, 2);
});

test('paying in the event pays the entry in Finanças, and never brings back one that was deleted', () => {
  const { vendor, finances, itemId } = posted();
  const paid = setPaymentPaid(vendor, 'p1', TODAY);
  const entry = { vendor: paid, payment: paid.payments[0] };
  const after = postPaymentsToFinances(finances, 'Festa', [entry], { onlyExisting: true });
  const [occurrence] = getOccurrencesInRange(after.data, '2026-12-01', '2026-12-31', TODAY);
  assert.deepEqual([occurrence.item.id, occurrence.paid], [itemId, true]);
  assert.equal(after.updated, 1);
  const gone = postPaymentsToFinances({ ...finances, items: [] }, 'Festa', [entry], { onlyExisting: true });
  assert.deepEqual([gone.data.items.length, gone.created, gone.updated], [0, 0, 0]);
});

test('paying in Finanças pays the event, and undoing it there undoes it here', () => {
  const { event, finances, itemId } = posted();
  const before = serializeFinancesData(finances);
  const after = serializeFinancesData(toggleOccurrencePaid(finances, itemId, '2026-12-20', TODAY));
  const changes = findPaidChanges(before, after);
  assert.deepEqual([...changes.keys()], [itemId]);

  const paid = applyPaidChanges(event, 'fin', changes, TODAY)!;
  assert.deepEqual([paid.vendors[0].payments[0].paid, paid.vendors[0].payments[0].paidDate], [true, TODAY]);
  const undone = applyPaidChanges(paid, 'fin', findPaidChanges(after, before), TODAY)!;
  assert.deepEqual([undone.vendors[0].payments[0].paid, undone.vendors[0].payments[0].paidDate], [false, undefined]);
  // Another page, or a change that is not about a payment, leaves the event alone.
  assert.equal(applyPaidChanges(event, 'other', changes, TODAY), null);
  assert.equal(findPaidChanges(before, serializeFinancesData({ ...parseFinancesData(before), currency: 'USD' })).size, 0);
});

test('a vendor is settled when everything is paid, and open again when it is not', () => {
  let vendor = setPaymentPaid(setPaymentPaid(buffet(), 'p1', TODAY), 'p2', TODAY);
  assert.equal(vendor.status, 'pago');
  vendor = setPaymentPaid(vendor, 'p2', null);
  assert.deepEqual([vendor.status, vendor.payments[1].paidDate], ['contratado', undefined]);
});

test('guests follow a table that changes its name, and are free when it is deleted', () => {
  const event = {
    ...createDefaultEventsData('wedding', '2027-06-12', TODAY),
    tables: [{ id: 't1', name: 'Mesa 1', capacity: 8, shape: 'round' as const }],
    guests: parseEventsData(JSON.stringify({ guests: [{ id: 'g1', name: 'Ana', table: 'Mesa 1' }, { id: 'g2', name: 'Bia', table: 'Mesa 2' }] })).guests,
  };
  const renamed = renameEventTable(event, { ...event.tables[0], name: 'Família' });
  assert.deepEqual(renamed.guests.map((g) => g.table), ['Família', 'Mesa 2']);
  assert.deepEqual(removeEventTable(renamed, 't1').guests.map((g) => g.table), [undefined, 'Mesa 2']);
});

test('new installments are for what is left to pay: what was paid stays', () => {
  const vendor = setPaymentPaid(buffet(), 'p1', TODAY);
  const plan = replanPayments(vendor.payments, { totalCents: 100000, installmentsCount: 2, firstInstallmentDate: '2027-02-10' });
  assert.deepEqual(plan.map((p) => [p.label, p.amountCents, p.paid]), [
    ['Sinal', 40000, true],
    ['Parcela 1/2', 30000, false],
    ['Parcela 2/2', 30000, false],
  ]);
  assert.deepEqual(replanPayments(vendor.payments, { totalCents: 40000, installmentsCount: 2, firstInstallmentDate: '2027-02-10' }).map((p) => p.label), ['Sinal']);
});

test('a contract attached to a vendor is a file in use, or it would be cleaned up as nobody\'s', () => {
  const vendor = { ...buffet(), attachments: [{ mediaId: 'media_abc_123', name: 'contrato.pdf' }] };
  const event = { ...createDefaultEventsData('generic', '2027-01-20', TODAY), vendors: [vendor], coverImage: 'media:media_cover_1' };
  const page = note('party', 'events', serializeEventsData(event));
  assert.deepEqual([...mediaInUse([page]).open].sort(), ['media_abc_123', 'media_cover_1']);
  const copy = parseEventsData(replaceMediaIds(page.content, new Map([['media_abc_123', 'media_new']])));
  assert.deepEqual([copy.vendors[0].attachments?.[0].mediaId, copy.coverImage], ['media_new', 'media:media_cover_1']);
});
