/**
 * What ties an event to other things kept by name or by id: a payment to its entry in
 * Finanças, and a guest to a table. Both sides have to change together.
 */
import {
  generateInstallmentPlan,
  type EventData,
  type EventTableConfig,
  type EventVendor,
  type EventVendorPayment,
  type InstallmentPlanInput,
} from './events.ts';
import {
  addFinanceItems,
  makeFinanceItemId,
  parseFinancesData,
  type FinanceItem,
  type FinancesData,
} from './finances.ts';

export interface EventPaymentEntry {
  vendor: EventVendor;
  payment: EventVendorPayment;
}

export interface PostedPayments {
  data: FinancesData;
  /** Id of the entry in Finanças, per payment. */
  links: Record<string, string>;
  created: number;
  updated: number;
}

/** Writes event payments into Finanças: one that is already there is updated, the others are added. */
export function postPaymentsToFinances(
  base: FinancesData,
  eventTitle: string,
  entries: readonly EventPaymentEntry[],
  { onlyExisting = false }: { onlyExisting?: boolean } = {},
): PostedPayments {
  const items = [...base.items];
  const links: Record<string, string> = {};
  const added: { paymentId: string; item: FinanceItem }[] = [];
  let updated = 0;

  for (const { vendor, payment } of entries) {
    const shared = {
      name: `${eventTitle} · ${vendor.vendorName} (${payment.label})`,
      amountCents: payment.amountCents,
      startDate: payment.dueDate,
      notes: `${vendor.itemName} — ${eventTitle}`,
      // Finanças marks the due date that was paid, not the day the money left.
      paidDates: payment.paid ? [payment.dueDate] : [],
    };
    const at = payment.linkedFinanceItemId
      ? items.findIndex((item) => item.id === payment.linkedFinanceItemId)
      : -1;
    if (at >= 0) {
      items[at] = { ...items[at], ...shared, paymentMethod: payment.method ?? items[at].paymentMethod };
      links[payment.id] = items[at].id;
      updated += 1;
    } else if (!onlyExisting) {
      added.push({
        paymentId: payment.id,
        item: {
          ...shared,
          id: makeFinanceItemId(),
          kind: 'expense',
          cycle: 'once',
          category: 'outros',
          paymentMethod: payment.method,
          tags: ['evento'],
          active: true,
          autoPay: false,
        },
      });
    }
  }

  const result = addFinanceItems({ ...base, items }, added.map((entry) => entry.item));
  // A page of Finanças that is full takes only the first ones.
  for (const { paymentId, item } of added.slice(0, result.added)) links[paymentId] = item.id;
  return { data: result.data, links, created: result.added, updated };
}

/** Marks one payment, and settles the vendor when it was the last one. `null` takes the mark off. */
export function setPaymentPaid(vendor: EventVendor, paymentId: string, paidDate: string | null): EventVendor {
  const payments = vendor.payments.map((p) =>
    p.id === paymentId ? { ...p, paid: paidDate !== null, paidDate: paidDate ?? undefined } : p,
  );
  const allPaid = payments.length > 0 && payments.every((p) => p.paid);
  const status =
    allPaid && vendor.status === 'contratado' ? 'pago' : !allPaid && vendor.status === 'pago' ? 'contratado' : vendor.status;
  return { ...vendor, status, payments };
}

/** Installments for what is left of the total. What was already paid stays as it is. */
export function replanPayments(
  payments: readonly EventVendorPayment[],
  input: InstallmentPlanInput,
): EventVendorPayment[] {
  const paid = payments.filter((p) => p.paid);
  const paidCents = paid.reduce((sum, p) => sum + p.amountCents, 0);
  return [...paid, ...generateInstallmentPlan({ ...input, totalCents: input.totalCents - paidCents })];
}

/** The entries of Finanças that became paid, or stopped being, between two versions of a page. */
export function findPaidChanges(before: string, after: string): Map<string, boolean> {
  const paidIn = (raw: string) =>
    new Map(parseFinancesData(raw).items.map((item) => [item.id, item.paidDates.includes(item.startDate)]));
  const was = paidIn(before);
  const changes = new Map<string, boolean>();
  for (const [id, paid] of paidIn(after)) {
    if (was.has(id) && was.get(id) !== paid) changes.set(id, paid);
  }
  return changes;
}

/** The event with those changes on the payments posted to that page, or `null` when none is its own. */
export function applyPaidChanges(
  event: EventData,
  financeNoteId: string,
  changes: ReadonlyMap<string, boolean>,
  todayIso: string,
): EventData | null {
  let changed = false;
  const vendors = event.vendors.map((vendor) => {
    let next = vendor;
    for (const p of vendor.payments) {
      const paid = p.linkedFinanceNoteId === financeNoteId && changes.get(p.linkedFinanceItemId ?? '');
      if (typeof paid !== 'boolean' || paid === p.paid) continue;
      next = setPaymentPaid(next, p.id, paid ? todayIso : null);
      changed = true;
    }
    return next;
  });
  return changed ? { ...event, vendors } : null;
}

/** Saves a table. Guests hold the name of theirs, so they follow it to the new one. */
export function renameEventTable(event: EventData, table: EventTableConfig): EventData {
  const tables = event.tables ?? [];
  const old = tables.find((t) => t.id === table.id);
  if (!old) return { ...event, tables: [...tables, table] };
  return {
    ...event,
    tables: tables.map((t) => (t.id === table.id ? table : t)),
    guests: event.guests.map((g) => (g.table?.trim() === old.name ? { ...g, table: table.name } : g)),
  };
}

/** Deletes a table and leaves its guests with no place. */
export function removeEventTable(event: EventData, tableId: string): EventData {
  const old = event.tables?.find((t) => t.id === tableId);
  if (!old) return event;
  return {
    ...event,
    tables: event.tables?.filter((t) => t.id !== tableId),
    guests: event.guests.map((g) => (g.table?.trim() === old.name ? { ...g, table: undefined } : g)),
  };
}
