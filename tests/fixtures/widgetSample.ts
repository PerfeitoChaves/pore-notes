import type { Note } from '../../src/types/note.ts';

/**
 * A made-up life, for the widgets to draw: the Android tests use what the app makes of it
 * (android/app/src/test/resources/widgets.json), and so do the pictures in the phone's widget list.
 */
export const SAMPLE_TODAY = '2027-01-14';

const page = (id: string, pageType: Note['pageType'], title: string, content: unknown): Note => ({
  id, pageType, title, content: JSON.stringify(content), pinned: false, createdAt: 1, updatedAt: 1,
} as Note);

const money = (id: string, name: string, amountCents: number, category: string, startDate: string, more: object = {}) => ({
  id, name, amountCents, kind: 'expense', cycle: 'once', category, startDate, active: true, paidDates: [], ...more,
});
const spent = (id: string, name: string, cents: number, category: string, day: string) => money(id, name, cents, category, day, { paidDates: [day] });
const subscription = (id: string, name: string, cents: number, category: string, startDate: string, cycle = 'monthly') =>
  money(id, name, cents, category, startDate, { kind: 'subscription', cycle, autoPay: true });

export const sampleNotes: Note[] = [
  page('agenda', 'agenda', 'Agenda', {
    events: [
      { id: 'a1', date: '2027-01-14', startTime: '09:00', title: 'Dentista', tag: 'Pessoal', done: false },
      { id: 'a2', date: '2027-01-14', startTime: '15:30', title: 'Ligar para o buffet', tag: 'Foco', done: false },
      { id: 'a3', date: '2027-01-15', startTime: '10:00', title: 'Entregar o relatório', tag: 'Foco', done: false },
    ],
  }),
  page('matriz', 'matrix', 'Prioridades', { items: [{ id: 'm1', quadrant: 'do', text: 'Pagar o aluguel', done: false }] }),
  page('rotina', 'routine', 'Rotina', {
    habits: [
      { id: 'h1', title: 'Treino', pillar: 'academia', days: [] },
      { id: 'h2', title: 'Ler dez páginas', pillar: 'estudo', days: [] },
    ],
    habitLogs: { '2027-01-14': ['h2'] }, splits: [], activeSplitId: '', workoutLogs: [],
  }),
  page('casamento', 'events', 'Casamento', {
    version: 1, presetKind: 'wedding', status: 'planejando', eventDate: '2027-06-19', currency: 'BRL', targetBudgetCents: 0, targetGuests: 0, notes: '',
    milestones: [
      { id: 't1', title: 'Fechar o salão', phase: 'estrategia', dueDate: '2027-01-05', done: true, priority: 'alta', category: 'local' },
      { id: 't2', title: 'Escolher as flores', phase: 'estrategia', dueDate: '2027-02-10', done: false, priority: 'media', category: 'decoracao' },
    ],
    vendors: [], guests: [], runOfShow: [],
  }),
  page('financas', 'finances', 'Finanças', {
    version: 1, currency: 'BRL', monthlyBudgetCents: 0,
    accounts: [
      { id: 'nu', name: 'Nubank', type: 'checking', balanceCents: 171200 },
      { id: 'dinheiro', name: 'Carteira', type: 'cash', balanceCents: 13000 },
    ],
    items: [
      money('i1', 'Salário', 420000, 'salario', '2026-09-05', { kind: 'income', cycle: 'monthly', autoPay: true }),
      money('i2', 'Freela', 90000, 'freelance', '2027-01-22', { kind: 'income' }),
      spent('i3', 'Mercado', 38640, 'alimentacao', '2027-01-08'),
      spent('i4', 'Almoço', 3290, 'alimentacao', '2027-01-14'),
      spent('i5', 'Uber', 1870, 'transporte', '2027-01-11'),
      spent('i6', 'Cinema', 6400, 'lazer', '2027-01-09'),
      spent('i7', 'Reforma', 64000, 'moradia', '2027-01-12'),
      money('i8', 'Internet', 11990, 'moradia', '2026-09-18', { cycle: 'monthly' }),
      money('i9', 'Academia', 16500, 'saude', '2026-09-20', { cycle: 'monthly' }),
      subscription('s1', 'Netflix', 5590, 'streaming', '2026-06-07'),
      subscription('s2', 'Spotify', 2390, 'streaming', '2026-06-16'),
      subscription('s3', 'iCloud', 1490, 'software', '2026-06-16'),
      subscription('s4', 'Jogos', 4990, 'lazer', '2026-06-25'),
      subscription('s5', 'Domínio', 4000, 'software', '2026-02-28', 'yearly'),
    ],
  }),
];
