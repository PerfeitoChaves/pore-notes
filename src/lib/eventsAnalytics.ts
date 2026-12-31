import {
  EVENT_CATEGORIES,
  VENDOR_STATUS_META,
  addDaysIso,
  addMonthsIso,
  diffDaysIso,
  exportEventScheduleMarkdown,
  formatCountdownLabel,
  formatEventDatePt,
  formatEventShortDatePt,
  getEventCategorySummary,
  getEventPhaseMeta,
  getGuestGroupLabel,
  getLocalTodayIso,
  getScheduleStartMinutes,
  getVendorEffectiveCents,
  isVendorContracted,
  makeEventItemId,
  summarizeEvent,
  type EventCategoryId,
  type EventCoverTheme,
  type EventData,
  type EventGuest,
  type EventMilestone,
  type EventMilestonePhase,
  type EventMusicSection,
  type EventPackingCategory,
  type EventScheduleBlock,
  type EventVendor,
  type GuestGroup,
  type GuestPriority,
  type ScheduleTrack,
} from './events.ts';
import { formatMoney, withPlainSpaces } from './finances.ts';
import { plural } from './plural.ts';

/* ─────────────────────────── Catalogs ──────────────────────────── */

export interface EssentialWeddingSlot {
  category: EventCategoryId;
  itemName: string;
  suggestedPct: number;
  criticalByMonthsBefore: number;
}

export const ESSENTIAL_WEDDING_SLOTS: readonly EssentialWeddingSlot[] = [
  { category: 'local', itemName: 'Local da recepção', suggestedPct: 18, criticalByMonthsBefore: 10 },
  { category: 'buffet', itemName: 'Buffet completo', suggestedPct: 28, criticalByMonthsBefore: 9 },
  { category: 'buffet', itemName: 'Bar & bebidas', suggestedPct: 7, criticalByMonthsBefore: 6 },
  { category: 'decoracao', itemName: 'Decoração & flores', suggestedPct: 14, criticalByMonthsBefore: 7 },
  { category: 'foto_video', itemName: 'Fotografia', suggestedPct: 6, criticalByMonthsBefore: 8 },
  { category: 'foto_video', itemName: 'Filmagem', suggestedPct: 4, criticalByMonthsBefore: 7 },
  { category: 'musica', itemName: 'DJ / Banda', suggestedPct: 4, criticalByMonthsBefore: 6 },
  { category: 'musica', itemName: 'Música da cerimônia', suggestedPct: 2, criticalByMonthsBefore: 5 },
  { category: 'traje_beleza', itemName: 'Trajes dos noivos', suggestedPct: 4, criticalByMonthsBefore: 5 },
  { category: 'traje_beleza', itemName: 'Beleza / Cabelo & Make', suggestedPct: 2, criticalByMonthsBefore: 4 },
  { category: 'cerimonial', itemName: 'Assessoria / Cerimonial', suggestedPct: 5, criticalByMonthsBefore: 9 },
  { category: 'convites', itemName: 'Convites & papelaria', suggestedPct: 3, criticalByMonthsBefore: 4 },
];

export const EVENT_COVER_THEMES: readonly {
  id: EventCoverTheme;
  label: string;
  description: string;
  swatch: string;
  previewGradient: string;
  defaultPalette: readonly { name: string; hex: string }[];
}[] = [
  {
    id: 'champagne',
    label: 'Champagne',
    description: 'Clássico quente e dourado',
    swatch: '#8b5e3c',
    previewGradient: 'linear-gradient(135deg, #f7f1e6 0%, #ede0cb 58%, #e1ccb0 100%)',
    defaultPalette: [
      { name: 'Champagne', hex: '#d9c5a3' },
      { name: 'Oliva', hex: '#6b7d5c' },
      { name: 'Terracota', hex: '#b56e4d' },
      { name: 'Marfim', hex: '#f4efe6' },
    ],
  },
  {
    id: 'botanical',
    label: 'Botânico',
    description: 'Verde oliva e jardim',
    swatch: '#4a6b52',
    previewGradient: 'linear-gradient(135deg, #eef3ee 0%, #d8e5d8 58%, #c0d4c2 100%)',
    defaultPalette: [
      { name: 'Sálvia', hex: '#7a9a7e' },
      { name: 'Eucalipto', hex: '#4a6b52' },
      { name: 'Linho', hex: '#f2efe9' },
      { name: 'Ouro velho', hex: '#b0915c' },
    ],
  },
  {
    id: 'terracotta',
    label: 'Terracota',
    description: 'Solar, rústico e mediterrâneo',
    swatch: '#a84d32',
    previewGradient: 'linear-gradient(135deg, #f8efe9 0%, #efd5c6 58%, #e3b9a2 100%)',
    defaultPalette: [
      { name: 'Terracota', hex: '#a84d32' },
      { name: 'Âmbar', hex: '#c87d4b' },
      { name: 'Areia', hex: '#e6d3bd' },
      { name: 'Oliva seca', hex: '#6e7251' },
    ],
  },
  {
    id: 'midnight',
    label: 'Meia-noite',
    description: 'Azul profundo e gala',
    swatch: '#2e4a73',
    previewGradient: 'linear-gradient(135deg, #edf1f8 0%, #d3dfef 58%, #b7cae4 100%)',
    defaultPalette: [
      { name: 'Azul noite', hex: '#233857' },
      { name: 'Ardósia', hex: '#54739a' },
      { name: 'Prata', hex: '#c7cfd9' },
      { name: 'Champagne', hex: '#d8be8f' },
    ],
  },
  {
    id: 'pearl',
    label: 'Pérola',
    description: 'Minimalista e editorial',
    swatch: '#5e5c64',
    previewGradient: 'linear-gradient(135deg, #f5f4f6 0%, #e7e5ea 58%, #d7d4dc 100%)',
    defaultPalette: [
      { name: 'Grafite', hex: '#3d3b42' },
      { name: 'Cinza seda', hex: '#96939d' },
      { name: 'Pérola', hex: '#efedf1' },
      { name: 'Blush suave', hex: '#cbb6b8' },
    ],
  },
  {
    id: 'rose',
    label: 'Rosé',
    description: 'Romântico, delicado e floral',
    swatch: '#a55268',
    previewGradient: 'linear-gradient(135deg, #faf0f3 0%, #f0d7df 58%, #e4bcc9 100%)',
    defaultPalette: [
      { name: 'Rosé antigo', hex: '#b56576' },
      { name: 'Petal', hex: '#e7c6cf' },
      { name: 'Marsala', hex: '#6d3b47' },
      { name: 'Creme', hex: '#f7f1ec' },
    ],
  },
  {
    id: 'lavender',
    label: 'Lavanda',
    description: 'Suave, poético e entardecer',
    swatch: '#6b5b95',
    previewGradient: 'linear-gradient(135deg, #f4f1f9 0%, #e2daf0 58%, #ccc0e4 100%)',
    defaultPalette: [
      { name: 'Lavanda', hex: '#7b6aa3' },
      { name: 'Lilás névoa', hex: '#cbbfe0' },
      { name: 'Ameixa', hex: '#4c3e6b' },
      { name: 'Gelo', hex: '#f2f0f5' },
    ],
  },
];

export const SCHEDULE_TRACK_META: Record<ScheduleTrack, { label: string; color: string }> = {
  cerimonia: { label: 'Cerimônia', color: '#8b5e3c' },
  festa: { label: 'Festa', color: '#7a5fa1' },
  bastidores: { label: 'Bastidores', color: '#4f7d7a' },
  noivos: { label: 'Noivos', color: '#b56576' },
};

export const MUSIC_SECTION_META: readonly { id: EventMusicSection; label: string; hint: string }[] = [
  { id: 'cerimonia', label: 'Cerimônia', hint: 'Entradas, votos e saída' },
  { id: 'recepcao', label: 'Recepção', hint: 'Coquetel, jantar e brindes' },
  { id: 'festa', label: 'Festa', hint: 'Primeira dança e pista' },
  { id: 'proibidas', label: 'Não tocar', hint: 'Músicas bloqueadas para o DJ/banda' },
];

export const PACKING_CATEGORY_META: readonly { id: EventPackingCategory; label: string }[] = [
  { id: 'documentos', label: 'Cartório & Documentos' },
  { id: 'kit_dia', label: 'Kit do Dia' },
  { id: 'diy_compras', label: 'Compras & DIY' },
  { id: 'enxoval', label: 'Enxoval & Lua de Mel' },
  { id: 'logistica', label: 'Logística & Envelopes' },
];

/* ────────────────────── Readiness & Insights ───────────────────── */

export interface EventReadinessPillar {
  score: number;
  label: string;
  detail: string;
}

export interface EventReadinessResult {
  score: number;
  label: string;
  pillars: {
    vendors: EventReadinessPillar;
    milestones: EventReadinessPillar;
    finances: EventReadinessPillar;
    guests: EventReadinessPillar;
  };
}

function slotMatchesVendor(slot: EssentialWeddingSlot, v: EventVendor): boolean {
  if (!isVendorContracted(v)) return false;
  if (v.category !== slot.category) return false;
  const hay = `${v.itemName} ${v.vendorName}`.toLocaleLowerCase('pt-BR');
  if (slot.itemName === 'Bar & bebidas') return /bar|bebida|drink|chop|espumante/.test(hay);
  if (slot.itemName === 'Buffet completo') return /buffet|jantar|gastronom|catering|coquetel/.test(hay) || !/bar|bebida|drink/.test(hay);
  if (slot.itemName === 'Filmagem') return /film|v[ií]deo|drone|cinema/.test(hay);
  if (slot.itemName === 'Fotografia') return /foto|ensaio|album|álbum/.test(hay);
  if (slot.itemName === 'Música da cerimônia') return /cerim[oô]nia|violino|coral|quarteto|ac[uú]stic/.test(hay);
  if (slot.itemName === 'DJ / Banda') return /dj|banda|som|pista|festa/.test(hay);
  if (slot.itemName === 'Beleza / Cabelo & Make') return /beleza|maquiag|make|cabelo|penteado|dia da noiva/.test(hay);
  if (slot.itemName === 'Trajes dos noivos') return /traje|vestido|terno|alfaiat|sapato/.test(hay);
  return true;
}

export function getEssentialCoverage(data: EventData): {
  slot: EssentialWeddingSlot;
  contracted: boolean;
  quoting: boolean;
  vendors: EventVendor[];
}[] {
  return ESSENTIAL_WEDDING_SLOTS.map((slot) => {
    const active = data.vendors.filter((v) => v.status !== 'descartado');
    const contractedVendors = active.filter((v) => slotMatchesVendor(slot, v));
    const quotingVendors =
      contractedVendors.length > 0
        ? []
        : active.filter((v) => !isVendorContracted(v) && v.category === slot.category);
    return {
      slot,
      contracted: contractedVendors.length > 0,
      quoting: quotingVendors.length > 0,
      vendors: contractedVendors.length > 0 ? contractedVendors : quotingVendors,
    };
  });
}

export function computeEventReadiness(
  data: EventData,
  todayIso: string = getLocalTodayIso(),
): EventReadinessResult {
  const sum = summarizeEvent(data, todayIso);
  const coverage = getEssentialCoverage(data);
  const essentialDone = coverage.filter((c) => c.contracted).length;

  const vendorScore =
    data.preset === 'wedding'
      ? Math.round((essentialDone / coverage.length) * 100)
      : sum.vendorsTotal > 0
        ? Math.round((sum.vendorsContracted / sum.vendorsTotal) * 100)
        : 0;

  const milestoneScore =
    sum.milestonesTotal > 0 ? Math.round((sum.milestonesDone / sum.milestonesTotal) * 100) : 0;

  let financeScore = 0;
  if (sum.totalBudgetCents > 0) {
    const withinBudget = sum.contractedCents <= sum.totalBudgetCents ? 35 : Math.max(0, 35 - Math.round(((sum.contractedCents - sum.totalBudgetCents) / sum.totalBudgetCents) * 50));
    const noOverdue = sum.overdueCount === 0 ? 30 : Math.max(0, 30 - sum.overdueCount * 10);
    const paymentRatio = sum.contractedCents > 0 ? Math.min(1, sum.paidCents / sum.contractedCents) : 0;
    const paidPart = Math.round(paymentRatio * 20);
    const contractPart =
      sum.vendorsContracted > 0
        ? Math.round((sum.contractsSignedCount / sum.vendorsContracted) * 15)
        : 0;
    financeScore = Math.max(0, Math.min(100, withinBudget + noOverdue + paidPart + contractPart));
  }

  let guestScore = 0;
  if (data.guests.length > 0) {
    const rsvpResolved = sum.guestsConfirmedPeople + sum.guestsDeclinedPeople;
    const rsvpPct = sum.guestsTotalPeople > 0 ? rsvpResolved / sum.guestsTotalPeople : 0;
    const invitesPct = sum.invitesSentCount / data.guests.length;
    const seatedCount = data.guests.filter((g) => g.rsvp !== 'recusado' && Boolean(g.table?.trim())).length;
    const seatableCount = data.guests.filter((g) => g.rsvp !== 'recusado').length;
    const seatedPct = seatableCount > 0 ? seatedCount / seatableCount : 0;
    guestScore = Math.round(rsvpPct * 50 + invitesPct * 25 + seatedPct * 25);
  }

  const score = Math.round(
    vendorScore * 0.3 + milestoneScore * 0.28 + financeScore * 0.24 + guestScore * 0.18,
  );
  const label =
    score >= 85
      ? 'Quase pronto'
      : score >= 60
        ? 'Bom ritmo'
        : score >= 35
          ? 'Em andamento'
          : 'Fase inicial';

  return {
    score,
    label,
    pillars: {
      vendors: {
        score: vendorScore,
        label: 'Fornecedores',
        detail:
          data.preset === 'wedding'
            ? `${essentialDone}/${coverage.length} essenciais`
            : `${sum.vendorsContracted}/${sum.vendorsTotal} fechados`,
      },
      milestones: {
        score: milestoneScore,
        label: 'Cronograma',
        detail: `${sum.milestonesDone}/${sum.milestonesTotal} tarefas`,
      },
      finances: {
        score: financeScore,
        label: 'Finanças',
        detail: sum.overdueCount > 0 ? plural(sum.overdueCount, 'parcela vencida', 'parcelas vencidas') : 'Em dia',
      },
      guests: {
        score: guestScore,
        label: 'Convidados',
        detail:
          sum.guestsTotalPeople > 0
            ? `${sum.guestsConfirmedPeople}/${sum.guestsTotalPeople} confirmados`
            : 'Lista vazia',
      },
    },
  };
}

export type EventInsightSeverity = 'danger' | 'warn' | 'info' | 'ok';
export type EventInsightTab = 'overview' | 'schedule' | 'vendors' | 'finances' | 'guests' | 'studio';

export interface EventInsight {
  id: string;
  severity: EventInsightSeverity;
  title: string;
  detail: string;
  targetTab: EventInsightTab;
  actionLabel: string;
  filterCategory?: EventCategoryId;
}

const SEVERITY_ORDER: Record<EventInsightSeverity, number> = {
  danger: 0,
  warn: 1,
  info: 2,
  ok: 3,
};

export function generateEventInsights(
  data: EventData,
  todayIso: string = getLocalTodayIso(),
): EventInsight[] {
  const insights: EventInsight[] = [];
  const sum = summarizeEvent(data, todayIso);
  const cats = getEventCategorySummary(data);

  if (sum.overdueCount > 0) {
    insights.push({
      id: 'overdue-payments',
      severity: 'danger',
      title: plural(sum.overdueCount, 'parcela vencida', 'parcelas vencidas'),
      detail: `${formatMoney(sum.overdueCents, data.currency)} aguardando baixa no fluxo mensal.`,
      targetTab: 'finances',
      actionLabel: 'Revisar parcelas',
    });
  }

  if (sum.totalBudgetCents > 0 && sum.contractedCents > sum.totalBudgetCents) {
    const excess = sum.contractedCents - sum.totalBudgetCents;
    insights.push({
      id: 'budget-over',
      severity: 'danger',
      title: `Orçamento ultrapassado em ${formatMoney(excess, data.currency)}`,
      detail: `Contratado atingiu ${Math.round((sum.contractedCents / sum.totalBudgetCents) * 100)}% do teto definido.`,
      targetTab: 'finances',
      actionLabel: 'Ajustar orçamento',
    });
  }

  for (const cat of cats) {
    if (cat.plannedCents > 0 && cat.contractedCents > cat.plannedCents) {
      insights.push({
        id: `cat-over-${cat.category}`,
        severity: 'warn',
        title: `${cat.shortLabel} acima do teto`,
        detail: `+${formatMoney(cat.contractedCents - cat.plannedCents, data.currency)} sobre o planejado.`,
        targetTab: 'vendors',
        actionLabel: 'Ver fornecedores',
        filterCategory: cat.category,
      });
    }
  }

  const limit10 = addDaysIso(todayIso, 10);
  const dueSoon = data.vendors
    .filter((v) => v.status !== 'descartado')
    .flatMap((v) => v.payments.map((p) => ({ v, p })))
    .filter(({ p }) => !p.paid && p.dueDate >= todayIso && p.dueDate <= limit10);
  if (dueSoon.length > 0) {
    const amount = dueSoon.reduce((acc, x) => acc + x.p.amountCents, 0);
    insights.push({
      id: 'due-soon-payments',
      severity: 'warn',
      title: `${plural(dueSoon.length, 'parcela', 'parcelas')} nos próximos 10 dias`,
      detail: `Total de ${formatMoney(amount, data.currency)} com vencimento próximo.`,
      targetTab: 'finances',
      actionLabel: 'Ver fluxo',
    });
  }

  if (sum.contractsUnsignedCount > 0) {
    insights.push({
      id: 'unsigned-contracts',
      severity: 'warn',
      title: `${plural(sum.contractsUnsignedCount, 'fornecedor', 'fornecedores')} sem contrato assinado`,
      detail: 'Marque a assinatura e anexe o PDF do contrato.',
      targetTab: 'vendors',
      actionLabel: 'Conferir contratos',
    });
  }

  const overdueTasks = data.milestones.filter((m) => !m.done && m.dueDate && m.dueDate < todayIso);
  const overdueDates = data.dates.filter((d) => !d.done && d.date < todayIso);
  if (overdueTasks.length + overdueDates.length > 0) {
    insights.push({
      id: 'overdue-schedule',
      severity: 'warn',
      title: `${plural(overdueTasks.length + overdueDates.length, 'prazo atrasado', 'prazos atrasados')} no cronograma`,
      detail: `${[
        overdueTasks.length > 0 && plural(overdueTasks.length, 'tarefa', 'tarefas'),
        overdueDates.length > 0 && plural(overdueDates.length, 'data', 'datas'),
      ].filter(Boolean).join(' e ')} em aberto depois do dia marcado.`,
      targetTab: 'schedule',
      actionLabel: 'Abrir cronograma',
    });
  }

  const schMetrics = computeScheduleMetrics(data.schedule);
  if (schMetrics.overlaps.size > 0) {
    insights.push({
      id: 'schedule-overlap',
      severity: 'info',
      title: `${plural(schMetrics.overlaps.size, 'bloco', 'blocos')} com horário sobreposto`,
      detail: 'Verifique se os momentos acontecem em paralelo (ex.: montagem e making of).',
      targetTab: 'schedule',
      actionLabel: 'Ver roteiro',
    });
  }

  // Seating alerts
  const tableConfigs = data.tables ?? [];
  const seatsUsed = new Map<string, number>();
  let confirmedWithoutTable = 0;
  for (const g of data.guests) {
    if (g.rsvp === 'recusado') continue;
    const count = g.adults + g.children + (g.babies ?? 0);
    const tbl = g.table?.trim();
    if (!tbl) {
      if (g.rsvp === 'confirmado') confirmedWithoutTable += count;
    } else {
      seatsUsed.set(tbl, (seatsUsed.get(tbl) ?? 0) + count);
    }
  }
  const overbooked = tableConfigs.filter((t) => (seatsUsed.get(t.name) ?? 0) > t.capacity);
  if (overbooked.length > 0) {
    insights.push({
      id: 'tables-overbooked',
      severity: 'danger',
      title: `${plural(overbooked.length, 'mesa', 'mesas')} acima da capacidade`,
      detail: `Excesso detectado em: ${overbooked.map((t) => t.name).slice(0, 3).join(', ')}.`,
      targetTab: 'guests',
      actionLabel: 'Organizar mesas',
    });
  } else if (confirmedWithoutTable > 0) {
    insights.push({
      id: 'guests-unseated',
      severity: 'info',
      title: `${plural(confirmedWithoutTable, 'confirmado', 'confirmados')} sem mesa definida`,
      detail: 'Aloque os convidados confirmados no mapa visual de mesas.',
      targetTab: 'guests',
      actionLabel: 'Abrir mesas',
    });
  }

  if (data.preset === 'wedding' && sum.countdownDays !== null && sum.countdownDays >= 0) {
    const monthsLeft = sum.countdownDays / 30;
    const missingCritical = getEssentialCoverage(data).filter(
      (c) => !c.contracted && c.slot.criticalByMonthsBefore >= monthsLeft,
    );
    if (missingCritical.length > 0) {
      insights.push({
        id: 'missing-critical-vendors',
        severity: 'info',
        title: plural(missingCritical.length, 'item essencial pendente', 'itens essenciais pendentes'),
        detail: `Priorize: ${missingCritical.slice(0, 3).map((m) => m.slot.itemName).join(', ')}.`,
        targetTab: 'vendors',
        actionLabel: 'Cotar itens',
        filterCategory: missingCritical[0].slot.category,
      });
    }
  }

  if (insights.length === 0) {
    insights.push({
      id: 'all-good',
      severity: 'ok',
      title: 'Planejamento sob controle',
      detail: 'Nenhuma pendência crítica, atraso de pagamento ou estouro de teto no momento.',
      targetTab: 'overview',
      actionLabel: 'Manter ritmo',
    });
  }

  return insights.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

/* ────────────── Financial Plan, Payers & What-If Sim ────────────── */

export interface EventSavingsPlan {
  monthsLeft: number;
  baseCents: number;
  contingencyPct: number;
  contingencyCents: number;
  totalNeededCents: number;
  coveredCents: number; // paid + received contributions
  remainingToSaveCents: number;
  monthlyTargetCents: number;
}

export function computeSavingsPlan(
  data: EventData,
  todayIso: string = getLocalTodayIso(),
): EventSavingsPlan {
  const sum = summarizeEvent(data, todayIso);
  const daysLeft = sum.countdownDays !== null ? Math.max(0, sum.countdownDays) : 0;
  const monthsLeft = Math.max(1, Math.ceil(daysLeft / 30));
  const baseCents = Math.max(sum.totalBudgetCents, sum.contractedCents);
  const contingencyPct = data.contingencyPct ?? 0;
  const contingencyCents = Math.round((baseCents * contingencyPct) / 100);
  const totalNeededCents = baseCents + contingencyCents;
  const coveredCents = sum.paidCents + sum.contributionsReceivedCents;
  const remainingToSaveCents = Math.max(0, totalNeededCents - coveredCents);
  const monthlyTargetCents = Math.ceil(remainingToSaveCents / monthsLeft);

  return {
    monthsLeft,
    baseCents,
    contingencyPct,
    contingencyCents,
    totalNeededCents,
    coveredCents,
    remainingToSaveCents,
    monthlyTargetCents,
  };
}

export interface PayerBreakdownRow {
  payer: string;
  paidCents: number;
  pendingCents: number;
  totalCents: number;
  sharePct: number;
}

export function computePayerBreakdown(data: EventData): {
  rows: PayerBreakdownRow[];
  unassignedCents: number;
  totalScheduledCents: number;
} {
  const map = new Map<string, { paidCents: number; pendingCents: number }>();
  for (const name of data.payers ?? []) {
    if (name.trim()) map.set(name.trim(), { paidCents: 0, pendingCents: 0 });
  }
  let unassignedCents = 0;
  let totalScheduledCents = 0;

  for (const v of data.vendors) {
    if (v.status === 'descartado') continue;
    for (const p of v.payments) {
      totalScheduledCents += p.amountCents;
      const payer = p.paidBy?.trim();
      if (!payer) {
        unassignedCents += p.amountCents;
        continue;
      }
      const entry = map.get(payer) ?? { paidCents: 0, pendingCents: 0 };
      if (p.paid) entry.paidCents += p.amountCents;
      else entry.pendingCents += p.amountCents;
      map.set(payer, entry);
    }
  }

  const rows: PayerBreakdownRow[] = [...map.entries()]
    .map(([payer, vals]) => {
      const totalCents = vals.paidCents + vals.pendingCents;
      return {
        payer,
        paidCents: vals.paidCents,
        pendingCents: vals.pendingCents,
        totalCents,
        sharePct: totalScheduledCents > 0 ? Math.round((totalCents / totalScheduledCents) * 100) : 0,
      };
    })
    .sort((a, b) => b.totalCents - a.totalCents);

  return { rows, unassignedCents, totalScheduledCents };
}

export interface GuestScenarioResult {
  baseGuests: number;
  simulatedGuests: number;
  baseTotalCents: number;
  simulatedTotalCents: number;
  deltaCents: number;
  withContingencyCents: number;
  budgetGapCents: number;
  costPerGuestCents: number;
  affectedVendors: { name: string; deltaCents: number; estimated: boolean }[];
}

export function simulateGuestScenario(data: EventData, simulatedGuests: number): GuestScenarioResult {
  const safeSim = Math.max(1, Math.round(simulatedGuests));
  const sum = summarizeEvent(data);
  const baseGuests = Math.max(1, sum.guestsConfirmedPeople > 0 ? sum.guestsConfirmedPeople : data.expectedGuests || 100);
  const activeContracted = data.vendors.filter(isVendorContracted);

  let baseTotalCents = 0;
  let simulatedTotalCents = 0;
  const affectedVendors: { name: string; deltaCents: number; estimated: boolean }[] = [];
  let hasExplicitPerGuestBuffet = false;

  for (const v of activeContracted) {
    const fixedEffective = getVendorEffectiveCents(v);
    if (v.pricingModel === 'per_guest' && v.unitPriceCents && v.unitPriceCents > 0) {
      if (v.category === 'buffet') hasExplicitPerGuestBuffet = true;
      const baseV = v.unitPriceCents * baseGuests;
      const simV = v.unitPriceCents * safeSim;
      baseTotalCents += baseV;
      simulatedTotalCents += simV;
      affectedVendors.push({ name: `${v.itemName} (${v.vendorName})`, deltaCents: simV - baseV, estimated: false });
    } else {
      baseTotalCents += fixedEffective;
      simulatedTotalCents += fixedEffective;
    }
  }

  // If no contracted vendor exists yet, estimate from totalBudget assuming 35% variable (buffet/drinks)
  if (activeContracted.length === 0 && data.totalBudgetCents > 0) {
    baseTotalCents = data.totalBudgetCents;
    const variableBase = data.categoryBudgets.buffet ?? Math.round(data.totalBudgetCents * 0.35);
    const fixedBase = data.totalBudgetCents - variableBase;
    const simVariable = Math.round((variableBase / baseGuests) * safeSim);
    simulatedTotalCents = fixedBase + simVariable;
    affectedVendors.push({
      name: 'Estimativa de Buffet & Bebidas',
      deltaCents: simVariable - variableBase,
      estimated: true,
    });
  } else if (!hasExplicitPerGuestBuffet) {
    // Estimate variable impact from contracted buffet vendor if marked fixed
    const buffet = activeContracted.find((v) => v.category === 'buffet');
    if (buffet) {
      const bVal = getVendorEffectiveCents(buffet);
      const simB = Math.round((bVal / baseGuests) * safeSim);
      const delta = simB - bVal;
      simulatedTotalCents += delta;
      if (delta !== 0) {
        affectedVendors.push({ name: `${buffet.vendorName} (proporcional)`, deltaCents: delta, estimated: true });
      }
    }
  }

  const contingencyPct = data.contingencyPct ?? 0;
  const withContingencyCents = Math.round(simulatedTotalCents * (1 + contingencyPct / 100));

  return {
    baseGuests,
    simulatedGuests: safeSim,
    baseTotalCents,
    simulatedTotalCents,
    deltaCents: simulatedTotalCents - baseTotalCents,
    withContingencyCents,
    budgetGapCents: data.totalBudgetCents > 0 ? data.totalBudgetCents - simulatedTotalCents : 0,
    costPerGuestCents: Math.round(simulatedTotalCents / safeSim),
    affectedVendors,
  };
}

/* ────────────────────── Schedule Metrics ───────────────────────── */

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function computeScheduleMetrics(blocks: readonly EventScheduleBlock[]): {
  durationsById: Map<string, number>;
  overlaps: Set<string>;
  totalMinutes: number;
  doneCount: number;
} {
  const durationsById = new Map<string, number>();
  const intervals: { id: string; start: number; end: number }[] = [];
  let totalMinutes = 0;

  const startOf = getScheduleStartMinutes(blocks);

  for (const b of blocks) {
    const start = startOf(b);
    let end = b.endTime ? toMinutes(b.endTime) : start + 30;
    while (end <= start) end += 1440; // handles midnight rollover e.g. 23:30–00:00
    const dur = Math.max(0, end - start);
    durationsById.set(b.id, dur);
    if (b.endTime) totalMinutes += dur;
    intervals.push({ id: b.id, start, end });
  }

  const overlaps = new Set<string>();
  for (let i = 0; i < intervals.length; i += 1) {
    for (let j = i + 1; j < intervals.length; j += 1) {
      const a = intervals[i];
      const b = intervals[j];
      if (a.start < b.end && b.start < a.end) {
        overlaps.add(a.id);
        overlaps.add(b.id);
      }
    }
  }

  return {
    durationsById,
    overlaps,
    totalMinutes,
    doneCount: blocks.filter((b) => b.done).length,
  };
}

/* ───────────────────── Vendor Comparisons ──────────────────────── */

export interface VendorComparisonRow {
  vendor: EventVendor;
  effectiveCents: number;
  perGuestCents: number;
  deltaVsMinCents: number;
  deltaPct: number;
  isLowest: boolean;
}

export interface VendorComparisonGroup {
  key: string;
  itemName: string;
  category: EventCategoryId;
  minCents: number;
  maxCents: number;
  spreadCents: number;
  hasWinner: boolean;
  rows: VendorComparisonRow[];
}

export function groupVendorComparisons(
  vendors: readonly EventVendor[],
  headcount: number,
): VendorComparisonGroup[] {
  const safeGuests = Math.max(1, headcount || 100);
  const map = new Map<string, EventVendor[]>();

  for (const v of vendors) {
    if (v.status === 'descartado') continue;
    const key = v.itemName.trim().toLocaleLowerCase('pt-BR');
    const list = map.get(key) ?? [];
    list.push(v);
    map.set(key, list);
  }

  const groups: VendorComparisonGroup[] = [];
  for (const [key, list] of map.entries()) {
    const priced = list
      .map((vendor) => {
        const effectiveCents =
          vendor.pricingModel === 'per_guest' && vendor.unitPriceCents
            ? vendor.unitPriceCents * safeGuests
            : getVendorEffectiveCents(vendor);
        return { vendor, effectiveCents };
      })
      .sort((a, b) => {
        const aPos = a.effectiveCents > 0 ? 0 : 1;
        const bPos = b.effectiveCents > 0 ? 0 : 1;
        if (aPos !== bPos) return aPos - bPos;
        return a.effectiveCents - b.effectiveCents;
      });

    const positiveValues = priced.map((x) => x.effectiveCents).filter((n) => n > 0);
    const minCents = positiveValues.length > 0 ? Math.min(...positiveValues) : 0;
    const maxCents = positiveValues.length > 0 ? Math.max(...positiveValues) : 0;

    groups.push({
      key,
      itemName: list[0].itemName,
      category: list[0].category,
      minCents,
      maxCents,
      spreadCents: maxCents - minCents,
      hasWinner: list.some(isVendorContracted),
      rows: priced.map(({ vendor, effectiveCents }) => ({
        vendor,
        effectiveCents,
        perGuestCents: Math.round(effectiveCents / safeGuests),
        deltaVsMinCents: minCents > 0 && effectiveCents > 0 ? effectiveCents - minCents : 0,
        deltaPct:
          minCents > 0 && effectiveCents > minCents
            ? Math.round(((effectiveCents - minCents) / minCents) * 100)
            : 0,
        isLowest: minCents > 0 && effectiveCents === minCents && list.length >= 2,
      })),
    });
  }

  return groups.sort((a, b) => {
    if (b.rows.length !== a.rows.length) return b.rows.length - a.rows.length;
    return a.itemName.localeCompare(b.itemName, 'pt-BR');
  });
}

/* ────────────────── Catering & Bulk Guest Import ───────────────── */

export interface DietaryGroupRow {
  label: string;
  count: number;
  guestNames: string[];
}

export function computeCateringCounts(guests: readonly EventGuest[]) {
  let adultsTotal = 0;
  let childrenTotal = 0;
  let babiesTotal = 0;
  let adultsConfirmed = 0;
  let childrenConfirmed = 0;
  let babiesConfirmed = 0;
  let pendingPeople = 0;
  let declinedPeople = 0;

  const dietMap = new Map<string, { label: string; count: number; guestNames: string[] }>();

  for (const g of guests) {
    const babies = g.babies ?? 0;
    const total = g.adults + g.children + babies;
    adultsTotal += g.adults;
    childrenTotal += g.children;
    babiesTotal += babies;
    if (g.rsvp === 'confirmado') {
      adultsConfirmed += g.adults;
      childrenConfirmed += g.children;
      babiesConfirmed += babies;
    } else if (g.rsvp === 'recusado') {
      declinedPeople += total;
    } else {
      pendingPeople += total;
    }
    if (g.rsvp !== 'recusado' && g.dietary?.trim()) {
      const tokens = g.dietary.split(/[,;/]+/).map((t) => t.trim()).filter(Boolean);
      for (const rawLabel of tokens) {
        const key = rawLabel.toLocaleLowerCase('pt-BR');
        const entry = dietMap.get(key) ?? { label: rawLabel, count: 0, guestNames: [] };
        entry.count += Math.max(1, g.adults + g.children);
        entry.guestNames.push(g.name);
        dietMap.set(key, entry);
      }
    }
  }

  return {
    adultsTotal,
    childrenTotal,
    babiesTotal,
    adultsConfirmed,
    childrenConfirmed,
    babiesConfirmed,
    pendingPeople,
    declinedPeople,
    totalPeople: adultsTotal + childrenTotal + babiesTotal,
    confirmedPeople: adultsConfirmed + childrenConfirmed + babiesConfirmed,
    buffetEquivalentConfirmed: adultsConfirmed + childrenConfirmed * 0.5,
    buffetEquivalentTotal: adultsTotal + childrenTotal * 0.5,
    dietaryGroups: [...dietMap.values()].sort((a, b) => b.count - a.count),
  };
}

/**
 * Parses a pasted guest list (one invitation/family per line).
 * Supported examples:
 *  - "Ana & Pedro (2)"
 *  - "Família Silva; 2 adultos, 1 criança; Mesa 1; Sem glúten"
 *  - "Carlos Eduardo - 3"
 */
export function parseBulkGuestsText(
  rawText: string,
  defaultGroup: GuestGroup = 'amigos',
  defaultPriority: GuestPriority = 'B',
): EventGuest[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const result: EventGuest[] = [];

  for (const line of lines) {
    const parts = line.split(/[;\t]/).map((p) => p.trim()).filter(Boolean);
    let namePart = parts[0] ?? '';
    let adults = 1;
    let children = 0;
    let babies = 0;
    let table: string | undefined;
    let dietary: string | undefined;
    let phone: string | undefined;

    // Extract count hints from line name, e.g. "(3)" or "- 2"
    const parenMatch = /\((\d+)\)\s*$/.exec(namePart);
    if (parenMatch) {
      adults = Math.max(1, Math.min(50, Number(parenMatch[1])));
      namePart = namePart.slice(0, parenMatch.index).trim();
    } else {
      const dashCountMatch = /\s+-\s+(\d+)\s*$/.exec(namePart);
      if (dashCountMatch) {
        adults = Math.max(1, Math.min(50, Number(dashCountMatch[1])));
        namePart = namePart.slice(0, dashCountMatch.index).trim();
      } else if (/\s(&|e)\s/i.test(namePart) && parts.length === 1) {
        adults = 2;
      }
    }

    for (let i = 1; i < parts.length; i += 1) {
      const token = parts[i];
      const low = token.toLocaleLowerCase('pt-BR');
      const adultMatch = /(\d+)\s*(?:adulto|ad\b|pessoa)/i.exec(token);
      const kidMatch = /(\d+)\s*(?:crian[cç]a|menor|kid)/i.exec(token);
      const babyMatch = /(\d+)\s*(?:beb[eê]|colo)/i.exec(token);

      if (adultMatch || kidMatch || babyMatch) {
        if (adultMatch) adults = Math.max(0, Math.min(50, Number(adultMatch[1])));
        if (kidMatch) children = Math.max(0, Math.min(50, Number(kidMatch[1])));
        if (babyMatch) babies = Math.max(0, Math.min(20, Number(babyMatch[1])));
      } else if (/^\d+$/.test(token)) {
        adults = Math.max(1, Math.min(50, Number(token)));
      } else if (low.includes('mesa')) {
        table = token;
      } else if (/^[\d\s()+-]{8,20}$/.test(token)) {
        phone = token;
      } else if (!dietary) {
        dietary = token;
      }
    }

    const cleanName = namePart.replace(/^[-*•\d.)\s]+/, '').trim();
    if (!cleanName) continue;

    result.push({
      id: makeEventItemId('gst'),
      name: cleanName.slice(0, 160),
      group: defaultGroup,
      priority: defaultPriority,
      rsvp: 'pendente',
      adults,
      children,
      babies: babies > 0 ? babies : undefined,
      table,
      phone,
      dietary,
      inviteSent: false,
    });
  }

  return result;
}

export function buildRsvpWhatsAppMessage(eventTitle: string, data: EventData, guest: EventGuest): string {
  const dateStr = formatEventDatePt(data.eventDate);
  const place = data.venueName ? ` em ${data.venueName}` : '';
  const total = guest.adults + guest.children + (guest.babies ?? 0);
  const seats = total > 1 ? `para vocês (${total} lugares)` : 'para você';
  return `Olá, ${guest.name}! Estamos organizando "${eventTitle || 'nosso evento'}" (${dateStr}${place}) e reservamos ${seats}. Pode confirmar se conseguem comparecer?`;
}

/* ────────────────── Milestone Date Recalculation ───────────────── */

const PHASE_MONTH_OFFSETS: Record<EventMilestonePhase, number> = {
  '12m+': -12,
  '9-12m': -10,
  '6-9m': -7,
  '3-6m': -4,
  '1-3m': -2,
  semana: 0,
  dia: 0,
  pos: 1,
};

export function recalculateWeddingMilestoneDates(
  milestones: readonly EventMilestone[],
  newEventDate: string,
): EventMilestone[] {
  return milestones.map((m) => {
    if (m.done) return m;
    if (m.phase === 'semana') return { ...m, dueDate: addDaysIso(newEventDate, -5) };
    if (m.phase === 'dia') return { ...m, dueDate: newEventDate };
    return { ...m, dueDate: addMonthsIso(newEventDate, PHASE_MONTH_OFFSETS[m.phase]) };
  });
}

/* ─────────────────────── Dossier Exporters ─────────────────────── */

export function exportEventPlaylistMarkdown(data: EventData, title: string): string {
  const lines = [`# Trilha Sonora & Músicas — ${title || 'Evento'}`, ''];
  const cues = data.musicCues ?? [];
  for (const sec of MUSIC_SECTION_META) {
    const items = cues.filter((c) => c.section === sec.id);
    if (items.length === 0) continue;
    lines.push(`## ${sec.label}`, '');
    for (const c of items) {
      const songText = c.song ? `${c.song}${c.artist ? ` — ${c.artist}` : ''}` : '_A definir_';
      lines.push(`- [${c.confirmed ? 'x' : ' '}] **${c.moment}:** ${songText}`);
      if (c.link) lines.push(`  Link: ${c.link}`);
      if (c.notes) lines.push(`  _${c.notes}_`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function exportEventCateringBrief(data: EventData, title: string): string {
  const c = computeCateringCounts(data.guests);
  const lines = [
    `# Resumo para Buffet & Catering — ${title || 'Evento'}`,
    '',
    `- **Data:** ${formatEventDatePt(data.eventDate)}${data.eventTime ? ` às ${data.eventTime}` : ''}`,
    ...(data.venueName ? [`- **Local:** ${data.venueName}`] : []),
    '',
    '## Contagem de Convidados',
    `- **Confirmados:** ${c.confirmedPeople} pessoas (${c.adultsConfirmed} adultos · ${c.childrenConfirmed} crianças · ${c.babiesConfirmed} bebês)`,
    `- **Equivalente buffet (confirmados, criança 0,5):** ${c.buffetEquivalentConfirmed}`,
    `- **Pendentes de RSVP:** ${c.pendingPeople} pessoas`,
    `- **Recusados:** ${c.declinedPeople} pessoas`,
    `- **Total na lista:** ${c.totalPeople} pessoas (eq. buffet: ${c.buffetEquivalentTotal})`,
    '',
  ];
  if (c.dietaryGroups.length > 0) {
    lines.push('## Restrições Alimentares', '');
    for (const dg of c.dietaryGroups) {
      lines.push(`- **${dg.label}:** ~${dg.count} pess. (${dg.guestNames.join(', ')})`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function exportEventDossierMarkdown(data: EventData, title: string): string {
  const sum = summarizeEvent(data);
  const readiness = computeEventReadiness(data);
  const savings = computeSavingsPlan(data);
  const payerInfo = computePayerBreakdown(data);
  const lines: string[] = [
    `# Dossiê Completo — ${title || 'Evento'}`,
    ...(data.subtitle ? [`_${data.subtitle}_`, ''] : ['']),
    `- **Prontidão geral:** ${readiness.score}% (${readiness.label})`,
    `- **Data:** ${formatEventDatePt(data.eventDate)}${data.eventTime ? ` às ${data.eventTime}` : ''}`,
    ...(data.ceremonyVenueName
      ? [`- **Cerimônia:** ${data.ceremonyVenueName}${data.ceremonyTime ? ` às ${data.ceremonyTime}` : ''}${data.ceremonyVenueAddress ? ` — ${data.ceremonyVenueAddress}` : ''}`]
      : []),
    ...(data.venueName
      ? [`- **Recepção:** ${data.venueName}${data.venueAddress ? ` — ${data.venueAddress}` : ''}`]
      : []),
    ...(data.dressCode ? [`- **Traje (Dress code):** ${data.dressCode}`] : []),
    ...(data.eventStyle ? [`- **Estilo:** ${data.eventStyle}`] : []),
    ...(data.palette && data.palette.length > 0
      ? [`- **Paleta:** ${data.palette.map((s) => `${s.name} (${s.hex})`).join(', ')}`]
      : []),
    '',
    '## Resumo Financeiro',
    `- **Orçamento total:** ${formatMoney(sum.totalBudgetCents, data.currency)}`,
    `- **Reserva de contingência (${savings.contingencyPct}%):** ${formatMoney(savings.contingencyCents, data.currency)}`,
    `- **Contratado:** ${formatMoney(sum.contractedCents, data.currency)}`,
    `- **Pago:** ${formatMoney(sum.paidCents, data.currency)} | **A pagar:** ${formatMoney(sum.pendingCents, data.currency)}`,
    `- **Aportes recebidos:** ${formatMoney(sum.contributionsReceivedCents, data.currency)}`,
    `- **Meta mensal de reserva (${savings.monthsLeft} meses):** ${formatMoney(savings.monthlyTargetCents, data.currency)}`,
    '',
  ];

  if (payerInfo.rows.length > 0) {
    lines.push('### Rateio por pagador', '');
    for (const r of payerInfo.rows) {
      lines.push(`- **${r.payer}:** ${formatMoney(r.totalCents, data.currency)} (${r.sharePct}%) — Pago ${formatMoney(r.paidCents, data.currency)}`);
    }
    lines.push('');
  }

  if (data.vendors.length > 0) {
    lines.push('## Fornecedores & Contratos', '');
    for (const cat of EVENT_CATEGORIES) {
      const list = data.vendors.filter((v) => v.category === cat.id && v.status !== 'descartado');
      if (list.length === 0) continue;
      lines.push(`### ${cat.label}`, '');
      for (const v of list) {
        const eff = formatMoney(getVendorEffectiveCents(v), data.currency);
        const signed = isVendorContracted(v) ? (v.contractSigned ? ' · Contrato assinado' : ' · Contrato pendente') : '';
        lines.push(`- **${v.itemName} — ${v.vendorName}** (${VENDOR_STATUS_META[v.status].label}${signed}): ${eff}`);
        if (v.contactName || v.phone) lines.push(`  Contato: ${[v.contactName, v.phone].filter(Boolean).join(' · ')}`);
        if (v.pixKey) lines.push(`  Pix: \`${v.pixKey}\``);
      }
      lines.push('');
    }
  }

  if (data.dates.length > 0) {
    lines.push('## Datas Importantes', '');
    for (const d of [...data.dates].sort((a, b) => a.date.localeCompare(b.date))) {
      lines.push(`- [${d.done ? 'x' : ' '}] **${formatEventShortDatePt(d.date)}${d.time ? ` ${d.time}` : ''}** — ${d.title}${d.location ? ` (${d.location})` : ''}`);
    }
    lines.push('');
  }

  if (data.schedule.length > 0) {
    lines.push(exportEventScheduleMarkdown(data, title), '');
  }

  if (data.guests.length > 0) {
    lines.push(exportEventCateringBrief(data, title), '');
    lines.push('### Lista de Convidados', '');
    for (const g of data.guests) {
      lines.push(`- ${g.name} · ${getGuestGroupLabel(g.group)} · ${g.adults + g.children + (g.babies ?? 0)} pess. · ${g.rsvp}${g.table ? ` · ${g.table}` : ''}`);
    }
    lines.push('');
  }

  if ((data.musicCues ?? []).length > 0) {
    lines.push(exportEventPlaylistMarkdown(data, title), '');
  }

  if ((data.packingItems ?? []).length > 0) {
    lines.push('## Checklist de Documentos, Compras & Kit do Dia', '');
    for (const p of data.packingItems ?? []) {
      lines.push(`- [${p.done ? 'x' : ' '}] ${p.quantity}x ${p.title}${p.owner ? ` (${p.owner})` : ''}`);
    }
    lines.push('');
  }

  if (data.milestones.length > 0) {
    lines.push('## Cronograma Completo', '');
    for (const m of data.milestones) {
      lines.push(`- [${m.done ? 'x' : ' '}] (${getEventPhaseMeta(m.phase).shortLabel}) ${m.title}${m.dueDate ? ` — até ${m.dueDate}` : ''}`);
    }
    lines.push('');
  }

  if (data.notes) {
    lines.push('## Observações Gerais', '', data.notes, '');
  }

  return withPlainSpaces(lines.join('\n').trim());
}

/* ──────────────── Smart Reschedule, Duplicate & Invite ─────────── */

export function rescheduleEventDates(data: EventData, nextEventDate: string): EventData {
  if (!nextEventDate || nextEventDate === data.eventDate) return data;
  const deltaDays = diffDaysIso(data.eventDate, nextEventDate);
  const nextDates = data.dates.map((d) =>
    d.done ? d : { ...d, date: addDaysIso(d.date, deltaDays) },
  );
  // A deadline that came from its phase is worked out again; one set by hand moves by as many days.
  const fromPhase = recalculateWeddingMilestoneDates(data.milestones, data.eventDate);
  const recalculated = recalculateWeddingMilestoneDates(data.milestones, nextEventDate);
  const nextMilestones = data.milestones.map((m, i) => {
    if (m.done || !m.dueDate) return m;
    return m.dueDate === fromPhase[i].dueDate ? recalculated[i] : { ...m, dueDate: addDaysIso(m.dueDate, deltaDays) };
  });
  return {
    ...data,
    eventDate: nextEventDate,
    dates: nextDates,
    milestones: nextMilestones,
  };
}

export interface DuplicateEventOptions {
  newDate?: string;
  recalculateDates?: boolean;
  resetProgress?: boolean;
  keepVendors?: boolean;
  keepGuests?: boolean;
}

export function duplicateEventData(
  source: EventData,
  opts: DuplicateEventOptions = {},
): EventData {
  const {
    newDate,
    recalculateDates = Boolean(newDate && newDate !== source.eventDate),
    resetProgress = true,
    keepVendors = true,
    keepGuests = true,
  } = opts;

  const cloned: EventData = JSON.parse(JSON.stringify(source)) as EventData;
  const vendorIdMap = new Map<string, string>();

  cloned.status = 'planejando';
  cloned.palette = source.palette?.map((sw) => ({ ...sw, id: makeEventItemId('clr') }));
  cloned.contributions = keepVendors
    ? source.contributions?.map((c) => ({
        ...c,
        id: makeEventItemId('ctr'),
        received: resetProgress ? false : c.received,
      }))
    : undefined;

  if (keepVendors) {
    cloned.vendors = source.vendors.map((v) => {
      const nextVendorId = makeEventItemId('vnd');
      vendorIdMap.set(v.id, nextVendorId);
      const nextStatus =
        resetProgress && (v.status === 'contratado' || v.status === 'pago')
          ? 'orcado'
          : v.status;
      return {
        ...v,
        id: nextVendorId,
        status: nextStatus,
        contractSigned: resetProgress ? undefined : v.contractSigned,
        contractDate: resetProgress ? undefined : v.contractDate,
        deliverables: v.deliverables?.map((dlv) => ({
          ...dlv,
          id: makeEventItemId('dlv'),
          done: resetProgress ? false : dlv.done,
        })),
        payments: v.payments.map((p) => ({
          ...p,
          id: makeEventItemId('pay'),
          paid: resetProgress ? false : p.paid,
          paidDate: resetProgress ? undefined : p.paidDate,
          // Always unlink from Finanças so duplicates never collide with existing ledger items
          linkedFinanceNoteId: undefined,
          linkedFinanceItemId: undefined,
        })),
      };
    });
  } else {
    cloned.vendors = [];
  }

  cloned.milestones = source.milestones.map((m) => ({
    ...m,
    id: makeEventItemId('ms'),
    done: resetProgress ? false : m.done,
  }));

  cloned.dates = source.dates.map((d) => ({
    ...d,
    id: makeEventItemId('dt'),
    vendorId: d.vendorId ? vendorIdMap.get(d.vendorId) : undefined,
    done: resetProgress ? false : d.done,
  }));

  cloned.schedule = source.schedule.map((s) => ({
    ...s,
    id: makeEventItemId('sch'),
    vendorId: s.vendorId ? vendorIdMap.get(s.vendorId) : undefined,
    done: resetProgress ? false : s.done,
  }));

  if (keepGuests) {
    cloned.tables = source.tables?.map((t) => ({ ...t, id: makeEventItemId('tbl') }));
    cloned.guests = source.guests.map((g) => ({
      ...g,
      id: makeEventItemId('gst'),
      rsvp: resetProgress ? 'pendente' : g.rsvp,
      saveTheDateSent: resetProgress ? false : g.saveTheDateSent,
      inviteSent: resetProgress ? false : g.inviteSent,
      giftReceived: resetProgress ? undefined : g.giftReceived,
      thankYouSent: resetProgress ? undefined : g.thankYouSent,
    }));
  } else {
    cloned.tables = undefined;
    cloned.guests = [];
  }

  cloned.musicCues = source.musicCues?.map((mc) => ({
    ...mc,
    id: makeEventItemId('mus'),
    confirmed: resetProgress ? false : mc.confirmed,
  }));

  cloned.packingItems = source.packingItems?.map((pk) => ({
    ...pk,
    id: makeEventItemId('pak'),
    vendorId: pk.vendorId ? vendorIdMap.get(pk.vendorId) : undefined,
    done: resetProgress ? false : pk.done,
  }));

  if (newDate && newDate !== source.eventDate) {
    if (recalculateDates) {
      return rescheduleEventDates(cloned, newDate);
    }
    cloned.eventDate = newDate;
  }
  return cloned;
}

export function buildEventInviteText(
  data: EventData,
  title: string,
  customNote?: string,
  todayIso: string = getLocalTodayIso(),
): string {
  const sum = summarizeEvent(data, todayIso);
  const lines: string[] = [];
  lines.push(`Save the Date — ${title.trim() || 'Nosso Evento'}`);
  if (data.subtitle) lines.push(data.subtitle);
  lines.push('');
  lines.push(
    `Data: ${formatEventDatePt(data.eventDate)}${data.eventTime ? ` às ${data.eventTime}` : ''}`,
  );
  if (sum.countdownDays !== null && sum.countdownDays >= 0) {
    lines.push(`Contagem: ${formatCountdownLabel(sum.countdownDays)}`);
  }
  if (data.ceremonyVenueName) {
    lines.push(
      `Cerimônia: ${data.ceremonyVenueName}${data.ceremonyTime ? ` (${data.ceremonyTime})` : ''}${data.ceremonyVenueAddress ? ` — ${data.ceremonyVenueAddress}` : ''}`,
    );
  }
  if (data.venueName) {
    lines.push(
      `${data.ceremonyVenueName ? 'Recepção' : 'Local'}: ${data.venueName}${data.venueAddress ? ` — ${data.venueAddress}` : ''}`,
    );
  }
  if (data.dressCode) {
    lines.push(`Traje: ${data.dressCode}`);
  }
  if (customNote?.trim()) {
    lines.push('');
    lines.push(customNote.trim());
  }
  return lines.join('\n').trim();
}
