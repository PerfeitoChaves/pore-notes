import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addDaysIso,
  addMonthsIso,
  buildWhatsAppUrl,
  collectUpcomingEvents,
  countUrgentEventItems,
  createDefaultEventsData,
  diffDaysIso,
  exportEventBudgetCsv,
  exportEventGuestsCsv,
  exportEventScheduleMarkdown,
  exportEventToMarkdown,
  generateInstallmentPlan,
  getEventCategorySummary,
  getEventMonthlyCashflow,
  getEventsExcerpt,
  getEventsSearchText,
  normalizeInstagramUrl,
  parseEventsData,
  sanitizeEventUrl,
  serializeEventsData,
  summarizeEvent,
} from '../src/lib/events.ts';
import type { Note } from '../src/types/note.ts';

test('wedding preset has realistic starter data and zero fake vendors or guests', () => {
  const data = createDefaultEventsData('wedding', '2027-06-12', '2026-06-12');
  assert.equal(data.preset, 'wedding');
  assert.equal(data.eventDate, '2027-06-12');
  assert.equal(data.expectedGuests, 120);
  assert.equal(data.totalBudgetCents, 6_000_000);
  assert.equal(data.vendors.length, 0);
  assert.equal(data.guests.length, 0);
  assert.ok(data.milestones.length >= 12);
  assert.equal(data.dates.length, 3);
  assert.equal(data.schedule.length, 9);
  const catSum = Object.values(data.categoryBudgets).reduce((a, b) => a + (b ?? 0), 0);
  assert.equal(catSum, data.totalBudgetCents);
});

test('custom preset starts empty', () => {
  const data = createDefaultEventsData('custom', '2027-03-01', '2026-12-01');
  assert.equal(data.milestones.length, 0);
  assert.equal(data.dates.length, 0);
  assert.equal(data.schedule.length, 0);
  assert.equal(data.vendors.length, 0);
  assert.equal(data.guests.length, 0);
});

test('generateInstallmentPlan splits centavos accurately with remainder on last installment', () => {
  const plan = generateInstallmentPlan({
    totalCents: 100_000, // R$ 1.000,00
    downPaymentCents: 20_000,
    downPaymentDate: '2027-01-10',
    installmentsCount: 3,
    firstInstallmentDate: '2027-02-10',
    method: 'Pix',
  });
  assert.equal(plan.length, 4);
  assert.equal(plan[0].label, 'Entrada / Sinal');
  assert.equal(plan[0].amountCents, 20_000);
  assert.equal(plan[1].amountCents, 26_666);
  assert.equal(plan[2].amountCents, 26_666);
  assert.equal(plan[3].amountCents, 26_668);
  assert.equal(plan[3].dueDate, '2027-04-10');
  assert.equal(
    plan.reduce((acc, p) => acc + p.amountCents, 0),
    100_000,
  );
});

test('parseEventsData sanitizes URLs, dates, enums, cents, and attachment IDs', () => {
  const raw = JSON.stringify({
    preset: 'invalid',
    currency: 'JPY',
    eventDate: 'bad-date',
    expectedGuests: -5,
    totalBudgetCents: 500_000.6,
    categoryBudgets: { local: 200_000, bogus: 999 },
    vendors: [
      {
        id: 'v1',
        itemName: 'Fotógrafo',
        category: 'foto_video',
        vendorName: 'Studio A',
        status: 'contratado',
        quotedCents: 400_000,
        contractedCents: 380_000,
        rating: 9,
        website: 'javascript:alert(1)',
        attachments: [
          { mediaId: 'media_ok_123', name: 'contrato.pdf' },
          { mediaId: '../bad/id', name: 'evil.pdf' },
        ],
        payments: [
          { id: 'p1', label: 'Sinal', dueDate: '2026-12-01', amountCents: 100_000, paid: true },
        ],
      },
    ],
    guests: [
      { id: 'g1', name: 'Ana & João', group: 'noiva', rsvp: 'confirmado', adults: 2, children: 1, inviteSent: true },
    ],
  });
  const parsed = parseEventsData(raw);
  assert.equal(parsed.preset, 'wedding');
  assert.equal(parsed.currency, 'BRL');
  assert.equal(parsed.expectedGuests, 0);
  assert.equal(parsed.totalBudgetCents, 500_001);
  assert.deepEqual(parsed.categoryBudgets, { local: 200_000 });
  assert.equal(parsed.vendors[0].rating, 5);
  assert.equal(parsed.vendors[0].website, undefined);
  assert.equal(parsed.vendors[0].attachments?.length, 1);
  assert.equal(parsed.vendors[0].attachments?.[0].mediaId, 'media_ok_123');
});

test('security URL helpers block unsafe schemes and normalize valid links', () => {
  assert.equal(sanitizeEventUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizeEventUrl('data:text/html,hi'), undefined);
  assert.equal(sanitizeEventUrl('studio.com.br'), 'https://studio.com.br/');
  assert.equal(normalizeInstagramUrl('@fotocasamento.sp'), 'https://instagram.com/fotocasamento.sp');
  assert.equal(normalizeInstagramUrl('https://evil.com/foo'), undefined);
  assert.equal(buildWhatsAppUrl('(11) 98765-4321'), 'https://wa.me/5511987654321');
  assert.equal(buildWhatsAppUrl('123'), undefined);
});

test('summarizeEvent, category summary, and monthly cashflow aggregate accurately', () => {
  const data = createDefaultEventsData('custom', '2027-06-12', '2026-12-28');
  data.totalBudgetCents = 1_000_000;
  data.expectedGuests = 100;
  data.categoryBudgets = { foto_video: 400_000, buffet: 600_000 };
  data.vendors = [
    {
      id: 'v1',
      itemName: 'Fotógrafo',
      category: 'foto_video',
      vendorName: 'Studio A',
      status: 'contratado',
      quotedCents: 420_000,
      contractedCents: 400_000,
      payments: [
        { id: 'p1', label: 'Entrada', dueDate: '2026-12-01', amountCents: 100_000, paid: true },
        { id: 'p2', label: 'Parcela 1', dueDate: '2026-12-15', amountCents: 150_000, paid: false },
        { id: 'p3', label: 'Parcela 2', dueDate: '2027-01-15', amountCents: 150_000, paid: false },
      ],
    },
    {
      id: 'v2',
      itemName: 'Fotógrafo',
      category: 'foto_video',
      vendorName: 'Studio B',
      status: 'orcado',
      quotedCents: 500_000,
      contractedCents: 0,
      payments: [],
    },
    {
      id: 'v3',
      itemName: 'Buffet',
      category: 'buffet',
      vendorName: 'Buffet Antigo',
      status: 'descartado',
      quotedCents: 700_000,
      contractedCents: 700_000,
      payments: [],
    },
  ];
  data.guests = [
    { id: 'g1', name: 'Família A', group: 'familia', rsvp: 'confirmado', adults: 2, children: 2, inviteSent: true, dietary: 'Sem glúten' },
    { id: 'g2', name: 'Amigo B', group: 'amigos', rsvp: 'pendente', adults: 1, children: 0, inviteSent: false },
    { id: 'g3', name: 'Primo C', group: 'familia', rsvp: 'recusado', adults: 2, children: 0, inviteSent: true },
  ];

  const sum = summarizeEvent(data, '2026-12-28');
  assert.equal(sum.contractedCents, 400_000);
  assert.equal(sum.quotedOnlyCents, 500_000);
  assert.equal(sum.paidCents, 100_000);
  assert.equal(sum.pendingCents, 300_000);
  assert.equal(sum.overdueCents, 150_000);
  assert.equal(sum.overdueCount, 1);
  assert.equal(sum.guestsTotalPeople, 7);
  assert.equal(sum.guestsConfirmedPeople, 4);
  assert.equal(sum.guestsPendingPeople, 1);
  assert.equal(sum.guestsDeclinedPeople, 2);
  assert.equal(sum.costPerGuestCents, 100_000);
  assert.equal(sum.dietaryCount, 1);
  assert.equal(sum.invitesSentCount, 2);

  const cats = getEventCategorySummary(data);
  const photo = cats.find((c) => c.category === 'foto_video');
  assert.ok(photo);
  assert.equal(photo.contractedCents, 400_000);
  assert.equal(photo.quotingCount, 1);

  const flow = getEventMonthlyCashflow(data, '2026-12-28');
  assert.equal(flow.length, 2);
  assert.equal(flow[0].monthKey, '2026-12');
  assert.equal(flow[0].totalCents, 250_000);
  assert.equal(flow[0].paidCents, 100_000);
  assert.equal(flow[0].overdueCents, 150_000);
});

test('collectUpcomingEvents and countUrgentEventItems respect locked notes and horizon', () => {
  const today = '2026-12-28';
  const ev = createDefaultEventsData('custom', addDaysIso(today, 30), today);
  ev.dates.push({ id: 'd1', title: 'Prova do vestido', date: addDaysIso(today, 3), done: false });
  ev.dates.push({ id: 'd2', title: 'Longe demais', date: addDaysIso(today, 40), done: false });
  ev.vendors.push({
    id: 'v1',
    itemName: 'Local',
    category: 'local',
    vendorName: 'Fazenda Sol',
    status: 'contratado',
    quotedCents: 100_000,
    contractedCents: 100_000,
    payments: [{ id: 'p1', label: 'Entrada', dueDate: addDaysIso(today, -1), amountCents: 50_000, paid: false }],
  });

  const unlocked: Note = {
    id: 'n1',
    title: 'Nosso Casamento',
    content: serializeEventsData(ev),
    pageType: 'events',
    pinned: false,
    parentId: null,
    createdAt: 1,
    updatedAt: 1,
  };
  const locked: Note = {
    ...unlocked,
    id: 'n2',
    title: 'Evento Secreto',
    lock: { v: 'fallback', salt: 'a', iv: 'b', ciphertext: 'c' },
  };

  const overview = collectUpcomingEvents([unlocked, locked], new Set(), today, 14);
  assert.equal(overview.eventCount, 1);
  assert.equal(overview.entries.length, 2);
  assert.equal(overview.entries[0].overdue, true);
  assert.equal(countUrgentEventItems([unlocked, locked], new Set(), today), 2);
});

test('exporters escape CSV formulas and produce valid Markdown and search text', () => {
  const data = createDefaultEventsData('custom', '2027-06-12', '2026-12-28');
  data.venueName = 'Chácara das Flores';
  data.vendors.push({
    id: 'v1',
    itemName: '=SUM(A1:A2)',
    category: 'local',
    vendorName: 'Fazenda, SP',
    status: 'contratado',
    quotedCents: 100_000,
    contractedCents: 100_000,
    payments: [],
  });
  data.guests.push({
    id: 'g1',
    name: '@Mariana',
    group: 'amigos',
    rsvp: 'confirmado',
    adults: 2,
    children: 0,
    inviteSent: true,
    table: 'Mesa 1',
  });
  data.schedule.push({ id: 's1', startTime: '17:00', endTime: '18:00', title: 'Cerimônia', done: false });

  const budgetCsv = exportEventBudgetCsv(data);
  assert.ok(budgetCsv.startsWith('\uFEFF'));
  assert.ok(budgetCsv.includes("'=SUM(A1:A2)"));
  assert.ok(budgetCsv.includes('"Fazenda, SP"'));

  const guestsCsv = exportEventGuestsCsv(data);
  assert.ok(guestsCsv.startsWith('\uFEFF'));
  assert.ok(guestsCsv.includes("'@Mariana"));

  const md = exportEventToMarkdown(data, 'Casamento');
  assert.ok(md.includes('# Casamento'));
  assert.ok(md.includes('Chácara das Flores'));
  assert.ok(exportEventScheduleMarkdown(data, 'Casamento').includes('17:00–18:00'));
  assert.ok(getEventsExcerpt(serializeEventsData(data), '2026-12-28').includes('1 fornecedor'));
  assert.ok(getEventsSearchText(serializeEventsData(data)).includes('Chácara das Flores'));
  assert.equal(diffDaysIso('2026-12-28', addMonthsIso('2026-12-28', 1)), 31);
});
