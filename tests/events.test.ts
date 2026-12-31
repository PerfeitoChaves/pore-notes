import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addDaysIso,
  addMonthsIso,
  buildWhatsAppUrl,
  collectUpcomingEvents,
  countUrgentEventItems,
  createDefaultEventsData,
  createEventFromForm,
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
  resolveEventModules,
  sanitizeEventUrl,
  serializeEventsData,
  sortScheduleBlocks,
  suggestEventMonogram,
  summarizeEvent,
  updateCategoryBudgetsForTotal,
  type EventStatus,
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

test('Eventos v2 parser sanitizes palette hex, music links, tables, contributions, packing, and guest fields', () => {
  const raw = JSON.stringify({
    preset: 'wedding',
    coverStyle: 'botanical',
    contingencyPct: 80,
    palette: [
      { id: 'c1', name: 'Oliva', hex: '#4A6B52' },
      { id: 'c2', name: 'Invalida', hex: 'red' },
    ],
    payers: ['Noiva', 'Noivo', 'Noiva'],
    contributions: [
      { id: 'ctr1', label: 'Ajuda pais', contributor: 'Pais', date: '2026-12-01', amountCents: 500_000, received: true },
    ],
    tables: [
      { id: 't1', name: 'Mesa 1', capacity: 8, shape: 'imperial' },
      { id: 't2', name: 'Mesa 2', capacity: 0, shape: 'unknown' },
    ],
    musicCues: [
      { id: 'm1', section: 'cerimonia', moment: 'Entrada', song: 'Canon in D', link: 'javascript:alert(1)', confirmed: true },
      { id: 'm2', section: 'festa', moment: 'Pista', song: 'Song', link: 'https://open.spotify.com/track/abc', confirmed: false },
    ],
    packingItems: [
      { id: 'pk1', category: 'kit_dia', title: 'Alianças', quantity: 1, done: false },
    ],
    vendors: [
      {
        id: 'v1',
        itemName: 'Buffet',
        category: 'buffet',
        vendorName: 'Sabor',
        status: 'contratado',
        pricingModel: 'per_guest',
        unitPriceCents: 20_000,
        quotedCents: 2_000_000,
        contractedCents: 2_000_000,
        contractSigned: true,
        pixKey: 'buffet@exemplo.com',
        deliverables: [{ id: 'd1', text: 'Coquetel volante', done: true }],
        payments: [{ id: 'p1', label: 'Sinal', dueDate: '2027-01-10', amountCents: 500_000, paid: true, paidBy: 'Noiva' }],
      },
    ],
    guests: [
      { id: 'g1', name: 'Casal', group: 'familia', priority: 'A', rsvp: 'confirmado', adults: 2, children: 1, babies: 1, saveTheDateSent: true, inviteSent: true },
    ],
  });

  const parsed = parseEventsData(raw);
  assert.equal(parsed.coverStyle, 'botanical');
  assert.equal(parsed.contingencyPct, 50); // clamped
  assert.equal(parsed.palette?.length, 1);
  assert.equal(parsed.palette?.[0].hex, '#4a6b52');
  assert.deepEqual(parsed.payers, ['Noiva', 'Noivo']);
  assert.equal(parsed.tables?.length, 2);
  assert.equal(parsed.tables?.[1].capacity, 1);
  assert.equal(parsed.tables?.[1].shape, 'round');
  assert.equal(parsed.musicCues?.[0].link, undefined);
  assert.equal(parsed.musicCues?.[1].link, 'https://open.spotify.com/track/abc');
  assert.equal(parsed.vendors[0].pricingModel, 'per_guest');
  assert.equal(parsed.vendors[0].unitPriceCents, 20_000);
  assert.equal(parsed.vendors[0].contractSigned, true);
  assert.equal(parsed.vendors[0].payments[0].paidBy, 'Noiva');
  assert.equal(parsed.guests[0].babies, 1);
  assert.equal(parsed.guests[0].priority, 'A');
});

test('eventsAnalytics computes readiness, insights, savings, payers, simulator, overlaps, comparator, catering, bulk import, and dossier', async () => {
  const analytics = await import('../src/lib/eventsAnalytics.ts');
  const data = createDefaultEventsData('wedding', '2027-06-28', '2026-12-28');
  assert.ok(data.milestones.length >= 25);
  data.totalBudgetCents = 5_000_000;
  data.expectedGuests = 100;
  data.contingencyPct = 10;
  data.contributions = [
    { id: 'c1', label: 'Depósito casal', contributor: 'Noivos', date: '2026-12-01', amountCents: 1_000_000, received: true },
  ];
  data.vendors = [
    {
      id: 'v1',
      itemName: 'Buffet',
      category: 'buffet',
      vendorName: 'Buffet A',
      status: 'contratado',
      pricingModel: 'per_guest',
      unitPriceCents: 20_000,
      quotedCents: 2_000_000,
      contractedCents: 2_000_000,
      contractSigned: false,
      payments: [
        { id: 'p1', label: 'Entrada', dueDate: '2026-12-10', amountCents: 500_000, paid: true, paidBy: 'Noiva' },
        { id: 'p2', label: 'Restante', dueDate: '2026-12-20', amountCents: 1_500_000, paid: false, paidBy: 'Noivo' },
      ],
    },
    {
      id: 'v2',
      itemName: 'Buffet',
      category: 'buffet',
      vendorName: 'Buffet B',
      status: 'orcado',
      quotedCents: 2_500_000,
      contractedCents: 0,
      payments: [],
    },
  ];
  data.guests = [
    { id: 'g1', name: 'Família Silva', group: 'familia', priority: 'A', rsvp: 'confirmado', adults: 2, children: 2, babies: 1, table: 'Mesa 1', dietary: 'Sem glúten', inviteSent: true },
  ];
  data.tables = [{ id: 't1', name: 'Mesa 1', capacity: 4, shape: 'round' }];
  data.schedule = [
    { id: 's1', startTime: '13:00', endTime: '15:30', title: 'Montagem', done: false },
    { id: 's2', startTime: '14:00', endTime: '16:00', title: 'Making of', done: false },
    { id: 's3', startTime: '23:30', endTime: '00:00', title: 'Encerramento', done: false },
  ];

  const readiness = analytics.computeEventReadiness(data, '2026-12-28');
  assert.ok(readiness.score > 0 && readiness.score <= 100);

  const insights = analytics.generateEventInsights(data, '2026-12-28');
  assert.ok(insights.some((i) => i.id === 'overdue-payments'));
  assert.ok(insights.some((i) => i.id === 'unsigned-contracts'));
  assert.ok(insights.some((i) => i.id === 'tables-overbooked'));

  const savings = analytics.computeSavingsPlan(data, '2026-12-28');
  assert.equal(savings.contingencyCents, 500_000);
  assert.equal(savings.coveredCents, 1_500_000);
  assert.equal(savings.remainingToSaveCents, 4_000_000);
  assert.ok(savings.monthlyTargetCents > 0);

  const payers = analytics.computePayerBreakdown(data);
  assert.equal(payers.rows.length, 3);
  assert.equal(payers.rows.find((r) => r.payer === 'Noivo')?.pendingCents, 1_500_000);

  const sim = analytics.simulateGuestScenario(data, 150);
  assert.equal(sim.baseGuests, 5);
  assert.equal(sim.simulatedTotalCents, 150 * 20_000);

  const metrics = analytics.computeScheduleMetrics(data.schedule);
  assert.equal(metrics.overlaps.has('s1'), true);
  assert.equal(metrics.overlaps.has('s2'), true);
  assert.equal(metrics.overlaps.has('s3'), false);
  assert.equal(metrics.durationsById.get('s3'), 30);

  const comps = analytics.groupVendorComparisons(data.vendors, 100);
  assert.equal(comps[0].rows.length, 2);
  assert.equal(comps[0].rows[0].isLowest, true);
  assert.equal(comps[0].spreadCents, 500_000);

  const catering = analytics.computeCateringCounts(data.guests);
  assert.equal(catering.adultsConfirmed, 2);
  assert.equal(catering.childrenConfirmed, 2);
  assert.equal(catering.babiesConfirmed, 1);
  assert.equal(catering.buffetEquivalentConfirmed, 3);
  assert.equal(catering.dietaryGroups[0].label, 'Sem glúten');

  const bulk = analytics.parseBulkGuestsText('Ana & Pedro (2)\nFamília Lima; 2 adultos, 1 criança; Mesa 2; Vegano\nCarlos - 3', 'amigos', 'A');
  assert.equal(bulk.length, 3);
  assert.equal(bulk[0].adults, 2);
  assert.equal(bulk[1].children, 1);
  assert.equal(bulk[1].table, 'Mesa 2');
  assert.equal(bulk[1].dietary, 'Vegano');
  assert.equal(bulk[2].adults, 3);

  const dossier = analytics.exportEventDossierMarkdown(data, 'Nosso Casamento');
  assert.ok(dossier.includes('# Dossiê Completo — Nosso Casamento'));
  assert.ok(dossier.includes('Rateio por pagador'));
  assert.ok(dossier.includes('Briefing') || dossier.includes('Resumo para Buffet'));
});

test('poreIconCatalog includes Eventos & Casamento category with 12 bespoke icons', async () => {
  const { PORE_ICON_CATEGORIES, PORE_ICONS } = await import('../src/data/poreIconCatalog.ts');
  assert.ok(PORE_ICON_CATEGORIES.some((c) => c.id === 'eventos' && c.label === 'Eventos & Casamento'));
  const expected = [
    'wedding-rings',
    'champagne',
    'wedding-cake',
    'bouquet',
    'ceremony-arch',
    'invitation',
    'seating-table',
    'bridal-attire',
    'party-confetti',
    'music-vinyl',
    'event-schedule',
    'honeymoon',
  ];
  const eventoIcons = PORE_ICONS.filter((i) => i.category === 'eventos');
  assert.equal(eventoIcons.length, 12);
  for (const id of expected) {
    assert.ok(
      eventoIcons.some((i) => i.id === id),
      `Missing eventos icon '${id}' in poreIconCatalog.ts`,
    );
  }
});

test('Eventos v3 parser strictly sanitizes coverImage, focus, status, font, accent, monogram, themes, and modules', () => {
  const validRaw = JSON.stringify({
    preset: 'wedding',
    status: 'confirmado',
    coverStyle: 'rose',
    coverImage: 'media:img_01-abc',
    coverFocusY: 140.4,
    monogram: '  A & L  ',
    fontStyle: 'classic',
    accentColor: '#A55268',
    modules: { guests: true, tables: false, ceremony: 'yes', music: true, packing: false },
  });
  const valid = parseEventsData(validRaw);
  assert.equal(valid.status, 'confirmado');
  assert.equal(valid.coverStyle, 'rose');
  assert.equal(valid.coverImage, 'media:img_01-abc');
  assert.equal(valid.coverFocusY, 100);
  assert.equal(valid.monogram, 'A & L');
  assert.equal(valid.fontStyle, 'classic');
  assert.equal(valid.accentColor, '#a55268');
  const resolved = resolveEventModules(valid);
  assert.deepEqual(resolved, {
    guests: true,
    tables: false,
    ceremony: true, // invalid 'yes' falls back to wedding default
    music: true,
    packing: false,
  });

  const lavRaw = JSON.stringify({
    preset: 'party',
    status: 'hacked',
    coverStyle: 'lavender',
    coverImage: 'https://evil.com/photo.jpg',
    coverFocusY: -25,
    monogram: 'ABCDEFGHIJKLMNOPQRSTUV',
    fontStyle: 'comic',
    accentColor: 'red',
  });
  const lav = parseEventsData(lavRaw);
  assert.equal(lav.status, undefined);
  assert.equal(lav.coverStyle, 'lavender');
  assert.equal(lav.coverImage, undefined);
  assert.equal(lav.coverFocusY, 0);
  assert.equal(lav.monogram?.length, 16);
  assert.equal(lav.fontStyle, undefined);
  assert.equal(lav.accentColor, undefined);

  const dataUri = parseEventsData(JSON.stringify({ coverImage: 'data:image/png;base64,AAAA' }));
  assert.equal(dataUri.coverImage, undefined);
});

test('suggestEventMonogram, resolveEventModules defaults, and updateCategoryBudgetsForTotal behave accurately', () => {
  assert.equal(suggestEventMonogram('Ana & Pedro'), 'A & P');
  assert.equal(suggestEventMonogram('Maria e João'), 'M & J');
  assert.equal(suggestEventMonogram('Nosso Casamento', 'Clara & Luca'), 'C & L');
  assert.equal(suggestEventMonogram('Festa de Equipe Pore'), 'EP');
  assert.equal(suggestEventMonogram('Encontro de Equipe Pore'), 'EEP');
  assert.equal(suggestEventMonogram('Summit'), 'SU');
  assert.equal(suggestEventMonogram(''), 'E');

  const corp = createDefaultEventsData('corporate', '2027-03-01', '2026-12-01');
  assert.equal(corp.coverStyle, 'midnight');
  assert.deepEqual(resolveEventModules(corp), {
    guests: true,
    tables: false,
    ceremony: false,
    music: false,
    packing: true,
  });

  const scaled = updateCategoryBudgetsForTotal(
    { categoryBudgets: { local: 500_000, buffet: 300_000, foto_video: 200_000 } },
    1_000_003,
  );
  const totalScaled = Object.values(scaled).reduce((acc, v) => acc + (v ?? 0), 0);
  assert.equal(totalScaled, 1_000_003);
  assert.equal(scaled.buffet, 300_001);
  assert.equal(scaled.foto_video, 200_001);
  assert.equal(scaled.local, 500_001);

  const fallback = updateCategoryBudgetsForTotal({ categoryBudgets: {} }, 5_000_000);
  assert.equal(Object.values(fallback).reduce((acc, v) => acc + (v ?? 0), 0), 5_000_000);
  assert.deepEqual(updateCategoryBudgetsForTotal({ categoryBudgets: { local: 100 } }, 0), {});
});

test('rescheduleEventDates, duplicateEventData, and buildEventInviteText handle v3 workflows cleanly', async () => {
  const analytics = await import('../src/lib/eventsAnalytics.ts');
  const source = createDefaultEventsData('wedding', '2027-06-12', '2026-12-28');
  source.subtitle = 'Ana & Pedro';
  source.ceremonyVenueName = 'Capela São José';
  source.ceremonyTime = '16:00';
  source.venueName = 'Fazenda Imperial';
  source.dressCode = 'Passeio Completo';
  source.dates = [
    { id: 'd_done', title: 'Sinal local', date: '2026-12-01', done: true },
    { id: 'd_open', title: 'Degustação', date: '2027-01-12', done: false, vendorId: 'v1' },
  ];
  source.milestones = [
    { id: 'm_done', phase: '12m+', title: 'Definir orçamento', dueDate: '2026-06-12', done: true },
    { id: 'm_open', phase: '1-3m', title: 'Fechar RSVP', dueDate: '2027-04-12', done: false },
  ];
  source.vendors = [
    {
      id: 'v1',
      itemName: 'Buffet',
      category: 'buffet',
      vendorName: 'Sabor Real',
      status: 'contratado',
      contractSigned: true,
      contractDate: '2026-11-01',
      quotedCents: 1_000_000,
      contractedCents: 1_000_000,
      deliverables: [{ id: 'dlv1', text: 'Menu degustação', done: true }],
      payments: [
        {
          id: 'p1',
          label: 'Entrada',
          dueDate: '2026-11-05',
          amountCents: 200_000,
          paid: true,
          paidDate: '2026-11-05',
          linkedFinanceNoteId: 'fin-note-1',
          linkedFinanceItemId: 'fin-item-1',
        },
      ],
    },
  ];
  source.guests = [
    { id: 'g1', name: 'Carlos', group: 'amigos', rsvp: 'confirmado', adults: 2, children: 0, inviteSent: true },
  ];
  source.tables = [{ id: 't1', name: 'Mesa 1', capacity: 8, shape: 'round' }];
  source.packingItems = [{ id: 'pk1', category: 'kit_dia', title: 'Alianças', quantity: 1, done: true, vendorId: 'v1' }];

  const shifted = analytics.rescheduleEventDates(source, '2027-07-12');
  assert.equal(shifted.eventDate, '2027-07-12');
  assert.equal(shifted.dates.find((d) => d.id === 'd_done')?.date, '2026-12-01');
  assert.equal(shifted.dates.find((d) => d.id === 'd_open')?.date, '2027-02-11'); // +30 days
  assert.equal(shifted.milestones.find((m) => m.id === 'm_done')?.dueDate, '2026-06-12');
  assert.equal(shifted.milestones.find((m) => m.id === 'm_open')?.dueDate, '2027-05-12');

  const dup = analytics.duplicateEventData(source, {
    newDate: '2028-06-12',
    recalculateDates: true,
    resetProgress: true,
    keepVendors: true,
    keepGuests: true,
  });
  assert.equal(dup.status, 'planejando');
  assert.equal(dup.eventDate, '2028-06-12');
  assert.notEqual(dup.vendors[0].id, 'v1');
  assert.equal(dup.vendors[0].status, 'orcado');
  assert.equal(dup.vendors[0].contractSigned, undefined);
  assert.equal(dup.vendors[0].deliverables?.[0].done, false);
  assert.equal(dup.vendors[0].payments[0].paid, false);
  assert.equal(dup.vendors[0].payments[0].linkedFinanceNoteId, undefined);
  assert.equal(dup.vendors[0].payments[0].linkedFinanceItemId, undefined);
  assert.equal(dup.dates[1].vendorId, dup.vendors[0].id);
  assert.equal(dup.packingItems?.[0].vendorId, dup.vendors[0].id);
  assert.equal(dup.packingItems?.[0].done, false);
  assert.equal(dup.guests[0].rsvp, 'pendente');
  assert.equal(dup.guests[0].inviteSent, false);
  assert.notEqual(dup.tables?.[0].id, 't1');

  const leanDup = analytics.duplicateEventData(source, { keepVendors: false, keepGuests: false, resetProgress: false });
  assert.equal(leanDup.vendors.length, 0);
  assert.equal(leanDup.guests.length, 0);
  assert.equal(leanDup.tables, undefined);
  assert.equal(leanDup.milestones.find((m) => m.title === 'Definir orçamento')?.done, true);

  const inviteText = analytics.buildEventInviteText(source, 'Nosso Casamento', 'Nos vemos lá!', '2027-05-12');
  assert.ok(inviteText.includes('Save the Date — Nosso Casamento'));
  assert.ok(inviteText.includes('Ana & Pedro'));
  assert.ok(inviteText.includes('Faltam 31 dias'));
  assert.ok(inviteText.includes('Cerimônia: Capela São José (16:00)'));
  assert.ok(inviteText.includes('Recepção: Fazenda Imperial'));
  assert.ok(inviteText.includes('Traje: Passeio Completo'));
  assert.ok(inviteText.includes('Nos vemos lá!'));
});


test('an event that is over asks for nothing but what is still to be paid', () => {
  const today = '2026-12-31';
  const page = (id: string, status: EventStatus, eventDate: string): Note => {
    const data = createDefaultEventsData('custom', eventDate, today);
    data.status = status;
    data.dates.push({ id: 'd', title: 'Prova do vestido', date: '2026-12-20', done: false });
    data.milestones.push({ id: 'm', title: 'Fechar convites', phase: '6m', dueDate: '2026-12-10', done: false });
    data.vendors.push({
      id: 'v',
      itemName: 'Fotografia',
      category: 'foto_video',
      vendorName: 'Estúdio',
      status: 'contratado',
      quotedCents: 100_00,
      contractedCents: 100_00,
      payments: [{ id: 'p', label: 'Última parcela', amountCents: 100_00, dueDate: '2026-12-28', paid: false }],
    });
    return {
      id,
      title: id,
      content: serializeEventsData(data),
      pageType: 'events',
      pinned: false,
      parentId: null,
      createdAt: 1,
      updatedAt: 1,
    };
  };
  const kinds = (status: EventStatus) =>
    collectUpcomingEvents([page('n', status, '2027-03-01')], new Set(), today)
      .entries.map((e) => e.kind)
      .sort();

  assert.deepEqual(kinds('planejando'), ['date', 'milestone', 'payment']);
  assert.deepEqual(kinds('concluido'), ['payment']);
  assert.deepEqual(kinds('arquivado'), []);
  assert.equal(countUrgentEventItems([page('n', 'arquivado', '2027-03-01')], new Set(), today), 0);

  // The countdown at the top belongs to an event that is still ahead.
  const both = collectUpcomingEvents(
    [page('past', 'arquivado', '2027-01-05'), page('done', 'concluido', '2027-01-06'), page('next', 'planejando', '2027-06-01')],
    new Set(),
    today,
  );
  assert.equal(both.primaryEvent?.noteId, 'next');
});

test('what happens after midnight comes at the end of the day script, not at its top', async () => {
  const { computeScheduleMetrics } = await import('../src/lib/eventsAnalytics.ts');
  const block = (id: string, startTime: string, endTime?: string) => ({ id, startTime, endTime, title: id, done: false });
  const party = [block('fim', '00:30'), block('festa', '22:00', '01:00'), block('making', '09:00')];
  assert.deepEqual(sortScheduleBlocks(party).map((b) => b.id), ['making', 'festa', 'fim']);
  // A day that starts early and has no night keeps its order.
  const race = [block('largada', '07:00'), block('entrega de kits', '04:30')];
  assert.deepEqual(sortScheduleBlocks(race).map((b) => b.id), ['entrega de kits', 'largada']);

  const data = createDefaultEventsData('custom', '2027-06-12', '2026-12-28');
  data.schedule = party;
  const md = exportEventScheduleMarkdown(data, 'Festa');
  assert.ok(md.indexOf('fim') > md.indexOf('festa'));
  assert.deepEqual([...computeScheduleMetrics(party).overlaps].sort(), ['festa', 'fim']);
});

test('moving the event keeps the deadlines that were set by hand, moved by as many days', async () => {
  const { recalculateWeddingMilestoneDates, rescheduleEventDates } = await import('../src/lib/eventsAnalytics.ts');
  const data = createDefaultEventsData('custom', '2027-06-12', '2026-12-28');
  data.milestones = [
    ...recalculateWeddingMilestoneDates([{ id: 'auto', phase: '3-6m', title: 'Automático', done: false }], '2027-06-12'),
    { id: 'mine', phase: '3-6m', title: 'Do meu jeito', dueDate: '2027-01-20', done: false },
    { id: 'none', phase: '3-6m', title: 'Sem prazo', done: false },
  ];
  const due = Object.fromEntries(rescheduleEventDates(data, '2027-06-13').milestones.map((m) => [m.id, m.dueDate]));
  assert.deepEqual(due, { auto: '2027-02-13', mine: '2027-01-21', none: undefined });
});

test('what was left empty in the creation form stays empty', () => {
  const form = { preset: 'wedding' as const, eventDate: '2027-06-12', subtitle: undefined, dressCode: undefined, totalBudgetCents: 0 };
  const event = createEventFromForm(form, '2026-12-31');
  assert.deepEqual([event.totalBudgetCents, event.categoryBudgets, event.subtitle, event.dressCode], [0, {}, undefined, undefined]);
  assert.ok(event.milestones.length > 0);
  // With no form, the starter plan as it is.
  assert.equal(createEventFromForm({}, '2026-12-31').totalBudgetCents, 6_000_000);
  const bare = createEventFromForm({ preset: 'party', includeStarterPlan: false, totalBudgetCents: 500_000 }, '2026-12-31');
  assert.deepEqual([bare.preset, bare.milestones.length, bare.totalBudgetCents], ['party', 0, 500_000]);
});
