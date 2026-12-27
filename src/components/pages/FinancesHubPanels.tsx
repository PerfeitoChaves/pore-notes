import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import {
  FINANCE_ACCOUNT_TYPES,
  FINANCE_CATEGORIES,
  FINANCE_CURRENCIES,
  formatCentsForInput,
  formatMoney,
  formatSignedCentsForInput,
  getAccountTypeMeta,
  getGoalProgress,
  makeFinanceAccountId,
  makeFinanceGoalId,
  parseMoneyInputToCents,
  parseSignedMoneyInputToCents,
  type AccountType,
  type AccountsPortfolioSummary,
  type CategoryBreakdown,
  type CurrencyCode,
  type FinanceAccount,
  type FinanceCategory,
  type FinanceGoal,
  type FinancesData,
} from '../../lib/finances';
import {
  CheckIcon,
  CloseIcon,
  CreditCardIcon,
  EditIcon,
  PlusIcon,
  TrashIcon,
  WalletIcon,
} from '../Icons';
import { PoreMeter } from '../PoreMeter';

const ACCOUNT_COLORS = [
  '#7C3AED',
  '#2563EB',
  '#16A34A',
  '#EA580C',
  '#0284C7',
  '#18181B',
  '#DB2777',
  '#CA8A04',
] as const;

const GOAL_TEMPLATES: readonly {
  name: string;
  icon: string;
  color: string;
  targetCents: number;
}[] = [
  { name: 'Reserva de emergência', icon: '🛡️', color: '#16A34A', targetCents: 15000_00 },
  { name: 'Viagem', icon: '✈️', color: '#0284C7', targetCents: 5000_00 },
  { name: 'Equipamento / Setup', icon: '💻', color: '#6366F1', targetCents: 6000_00 },
  { name: 'Investimentos', icon: '📈', color: '#0D9488', targetCents: 10000_00 },
];

const ACCOUNT_TEMPLATES: readonly {
  name: string;
  type: AccountType;
  color: string;
  creditLimitCents?: number;
}[] = [
  { name: 'Conta Principal', type: 'checking', color: '#2563EB' },
  { name: 'Cartão de Crédito', type: 'credit', color: '#7C3AED', creditLimitCents: 5000_00 },
  { name: 'Reserva / Poupança', type: 'savings', color: '#16A34A' },
  { name: 'Corretora / Invest.', type: 'investment', color: '#0284C7' },
  { name: 'Carteira (Dinheiro)', type: 'cash', color: '#CA8A04' },
];

/* ─────────────────────────── Account Editor Modal ─────────────────────────── */

interface AccountDraft {
  editingId: string | null;
  name: string;
  type: AccountType;
  color: string;
  balanceText: string;
  limitText: string;
  closingDayText: string;
  dueDayText: string;
}

function createAccountDraft(
  currency: CurrencyCode,
  account?: FinanceAccount,
  preset?: (typeof ACCOUNT_TEMPLATES)[number],
): AccountDraft {
  if (account) {
    return {
      editingId: account.id,
      name: account.name,
      type: account.type,
      color: account.color ?? getAccountTypeMeta(account.type).color,
      balanceText: formatSignedCentsForInput(account.balanceCents, currency),
      limitText: account.creditLimitCents
        ? formatCentsForInput(account.creditLimitCents, currency)
        : '',
      closingDayText: account.closingDay ? String(account.closingDay) : '',
      dueDayText: account.dueDay ? String(account.dueDay) : '',
    };
  }
  if (preset) {
    return {
      editingId: null,
      name: preset.name,
      type: preset.type,
      color: preset.color,
      balanceText: '',
      limitText: preset.creditLimitCents
        ? formatCentsForInput(preset.creditLimitCents, currency)
        : '',
      closingDayText: preset.type === 'credit' ? '3' : '',
      dueDayText: preset.type === 'credit' ? '10' : '',
    };
  }
  return {
    editingId: null,
    name: '',
    type: 'checking',
    color: '#2563EB',
    balanceText: '',
    limitText: '',
    closingDayText: '',
    dueDayText: '',
  };
}

function FinanceAccountModal({
  draft: initialDraft,
  currency,
  onSave,
  onDelete,
  onClose,
}: {
  draft: AccountDraft;
  currency: CurrencyCode;
  onSave: (account: FinanceAccount) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<AccountDraft>(initialDraft);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  useFocusTrap(dialogRef, true);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const currencySymbol =
    FINANCE_CURRENCIES.find((c) => c.code === currency)?.symbol ?? 'R$';

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const name = draft.name.trim();
    if (!name) {
      setError('Informe o nome da conta ou cartão.');
      nameRef.current?.focus();
      return;
    }

    const balanceCents = draft.balanceText.trim()
      ? parseSignedMoneyInputToCents(draft.balanceText)
      : 0;
    const creditLimitCents =
      draft.type === 'credit' ? parseMoneyInputToCents(draft.limitText) : 0;
    const parseDay = (raw: string): number | undefined => {
      const n = Number.parseInt(raw, 10);
      return Number.isFinite(n) && n >= 1 && n <= 31 ? n : undefined;
    };
    const closingDay = draft.type === 'credit' ? parseDay(draft.closingDayText) : undefined;
    const dueDay = draft.type === 'credit' ? parseDay(draft.dueDayText) : undefined;

    onSave({
      id: draft.editingId ?? makeFinanceAccountId(),
      name: name.slice(0, 60),
      type: draft.type,
      color: draft.color,
      balanceCents,
      ...(creditLimitCents > 0 ? { creditLimitCents } : {}),
      ...(closingDay ? { closingDay } : {}),
      ...(dueDay ? { dueDay } : {}),
    });
  };

  return (
    <div className="picker-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="fin-modal"
        role="dialog"
        aria-modal="true"
        aria-label={draft.editingId ? 'Editar conta ou cartão' : 'Nova conta ou cartão'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fin-modal-head">
          <h2 className="fin-modal-title">
            {draft.editingId ? 'Editar conta / cartão' : 'Nova conta ou cartão'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="fin-modal-body">
          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-acc-name">Nome</label>
              <input
                ref={nameRef}
                id="fin-acc-name"
                type="text"
                className="fin-input"
                placeholder="Ex.: Nubank, Itaú Black, Carteira"
                maxLength={60}
                value={draft.name}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, name: e.target.value }));
                  if (error) setError(null);
                }}
              />
            </div>

            <div className="fin-form-field">
              <label htmlFor="fin-acc-type">Tipo</label>
              <select
                id="fin-acc-type"
                className="fin-input"
                value={draft.type}
                onChange={(e) => {
                  const nextType = e.target.value as AccountType;
                  setDraft((p) => ({
                    ...p,
                    type: nextType,
                    color: getAccountTypeMeta(nextType).color,
                  }));
                }}
              >
                {FINANCE_ACCOUNT_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {draft.type === 'credit' ? (
            <>
              <div className="fin-form-row">
                <div className="fin-form-field">
                  <label htmlFor="fin-acc-limit">Limite do cartão ({currencySymbol})</label>
                  <input
                    id="fin-acc-limit"
                    type="text"
                    inputMode="decimal"
                    className="fin-input"
                    placeholder="5000,00"
                    value={draft.limitText}
                    onChange={(e) => setDraft((p) => ({ ...p, limitText: e.target.value }))}
                  />
                </div>
                <div className="fin-form-field">
                  <label htmlFor="fin-acc-bal">Ajuste / fatura anterior ({currencySymbol})</label>
                  <input
                    id="fin-acc-bal"
                    type="text"
                    inputMode="decimal"
                    className="fin-input"
                    placeholder="0,00"
                    value={draft.balanceText}
                    onChange={(e) => setDraft((p) => ({ ...p, balanceText: e.target.value }))}
                  />
                </div>
              </div>

              <div className="fin-form-row">
                <div className="fin-form-field">
                  <label htmlFor="fin-acc-close">Dia de fechamento (1–31)</label>
                  <input
                    id="fin-acc-close"
                    type="number"
                    min={1}
                    max={31}
                    className="fin-input"
                    placeholder="Ex.: 3"
                    value={draft.closingDayText}
                    onChange={(e) => setDraft((p) => ({ ...p, closingDayText: e.target.value }))}
                  />
                </div>
                <div className="fin-form-field">
                  <label htmlFor="fin-acc-due">Dia de vencimento (1–31)</label>
                  <input
                    id="fin-acc-due"
                    type="number"
                    min={1}
                    max={31}
                    className="fin-input"
                    placeholder="Ex.: 10"
                    value={draft.dueDayText}
                    onChange={(e) => setDraft((p) => ({ ...p, dueDayText: e.target.value }))}
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="fin-form-field">
              <label htmlFor="fin-acc-bal">Saldo inicial / base ({currencySymbol})</label>
              <input
                id="fin-acc-bal"
                type="text"
                inputMode="decimal"
                className="fin-input"
                placeholder="Ex.: 2500,00"
                value={draft.balanceText}
                onChange={(e) => setDraft((p) => ({ ...p, balanceText: e.target.value }))}
              />
            </div>
          )}

          <div className="fin-form-field">
            <label>Cor</label>
            <div className="fin-swatches">
              {ACCOUNT_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={`fin-swatch${draft.color.toUpperCase() === hex ? ' is-selected' : ''}`}
                  style={{ background: hex }}
                  aria-label={`Cor ${hex}`}
                  onClick={() => setDraft((p) => ({ ...p, color: hex }))}
                />
              ))}
            </div>
          </div>

          {error && (
            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--danger)' }} role="alert">
              {error}
            </p>
          )}

          <div className="fin-modal-foot">
            <div className="fin-modal-foot-left">
              {draft.editingId && onDelete && (
                <button
                  type="button"
                  className="fin-btn-danger"
                  onClick={() => onDelete(draft.editingId!)}
                >
                  <TrashIcon size={14} />
                  <span>Excluir</span>
                </button>
              )}
            </div>
            <div className="fin-modal-foot-right">
              <button type="button" className="spec-ghost-btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="spec-primary-btn">
                {draft.editingId ? 'Salvar' : 'Adicionar'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─────────────────────────── Goal Editor Modal ─────────────────────────── */

interface GoalDraft {
  editingId: string | null;
  name: string;
  icon: string;
  targetText: string;
  currentText: string;
  deadline: string;
  color: string;
  notes: string;
}

function createGoalDraft(
  currency: CurrencyCode,
  goal?: FinanceGoal,
  template?: (typeof GOAL_TEMPLATES)[number],
): GoalDraft {
  if (goal) {
    return {
      editingId: goal.id,
      name: goal.name,
      icon: goal.icon ?? '🎯',
      targetText: formatCentsForInput(goal.targetCents, currency),
      currentText: goal.currentCents > 0 ? formatCentsForInput(goal.currentCents, currency) : '',
      deadline: goal.deadline ?? '',
      color: goal.color ?? '#16A34A',
      notes: goal.notes ?? '',
    };
  }
  if (template) {
    return {
      editingId: null,
      name: template.name,
      icon: template.icon,
      targetText: formatCentsForInput(template.targetCents, currency),
      currentText: '',
      deadline: '',
      color: template.color,
      notes: '',
    };
  }
  return {
    editingId: null,
    name: '',
    icon: '🎯',
    targetText: '',
    currentText: '',
    deadline: '',
    color: '#16A34A',
    notes: '',
  };
}

function FinanceGoalModal({
  draft: initialDraft,
  currency,
  onSave,
  onDelete,
  onClose,
}: {
  draft: GoalDraft;
  currency: CurrencyCode;
  onSave: (goal: FinanceGoal) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<GoalDraft>(initialDraft);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  useFocusTrap(dialogRef, true);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const currencySymbol =
    FINANCE_CURRENCIES.find((c) => c.code === currency)?.symbol ?? 'R$';

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const name = draft.name.trim();
    if (!name) {
      setError('Informe o nome da meta ou reserva.');
      nameRef.current?.focus();
      return;
    }
    const targetCents = parseMoneyInputToCents(draft.targetText);
    if (targetCents <= 0) {
      setError('Informe um valor alvo maior que zero.');
      return;
    }
    const currentCents = draft.currentText.trim()
      ? parseMoneyInputToCents(draft.currentText)
      : 0;

    onSave({
      id: draft.editingId ?? makeFinanceGoalId(),
      name: name.slice(0, 60),
      targetCents,
      currentCents,
      ...(draft.deadline ? { deadline: draft.deadline } : {}),
      color: draft.color,
      ...(draft.icon.trim() ? { icon: draft.icon.trim().slice(0, 16) } : {}),
      ...(draft.notes.trim() ? { notes: draft.notes.trim().slice(0, 200) } : {}),
    });
  };

  return (
    <div className="picker-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="fin-modal"
        role="dialog"
        aria-modal="true"
        aria-label={draft.editingId ? 'Editar meta' : 'Nova meta ou reserva'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fin-modal-head">
          <h2 className="fin-modal-title">
            {draft.editingId ? 'Editar meta / caixinha' : 'Nova meta ou reserva'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="fin-modal-body">
          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-goal-name">Nome da meta</label>
              <input
                ref={nameRef}
                id="fin-goal-name"
                type="text"
                className="fin-input"
                placeholder="Ex.: Reserva de emergência, Viagem"
                maxLength={60}
                value={draft.name}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, name: e.target.value }));
                  if (error) setError(null);
                }}
              />
            </div>

            <div className="fin-form-field">
              <label htmlFor="fin-goal-icon">Ícone / Emoji</label>
              <input
                id="fin-goal-icon"
                type="text"
                className="fin-input"
                placeholder="🎯"
                maxLength={12}
                value={draft.icon}
                onChange={(e) => setDraft((p) => ({ ...p, icon: e.target.value }))}
              />
            </div>
          </div>

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-goal-target">Valor alvo ({currencySymbol})</label>
              <input
                id="fin-goal-target"
                type="text"
                inputMode="decimal"
                className="fin-input"
                placeholder="10000,00"
                value={draft.targetText}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, targetText: e.target.value }));
                  if (error) setError(null);
                }}
              />
            </div>

            <div className="fin-form-field">
              <label htmlFor="fin-goal-current">Já guardado ({currencySymbol})</label>
              <input
                id="fin-goal-current"
                type="text"
                inputMode="decimal"
                className="fin-input"
                placeholder="0,00"
                value={draft.currentText}
                onChange={(e) => setDraft((p) => ({ ...p, currentText: e.target.value }))}
              />
            </div>
          </div>

          <div className="fin-form-row">
            <div className="fin-form-field">
              <label htmlFor="fin-goal-deadline">Prazo desejado (opcional)</label>
              <input
                id="fin-goal-deadline"
                type="date"
                className="fin-input"
                value={draft.deadline}
                onChange={(e) => setDraft((p) => ({ ...p, deadline: e.target.value }))}
              />
            </div>

            <div className="fin-form-field">
              <label>Cor</label>
              <div className="fin-swatches">
                {ACCOUNT_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`fin-swatch${draft.color.toUpperCase() === hex ? ' is-selected' : ''}`}
                    style={{ background: hex }}
                    aria-label={`Cor ${hex}`}
                    onClick={() => setDraft((p) => ({ ...p, color: hex }))}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="fin-form-field">
            <label htmlFor="fin-goal-notes">Observações (opcional)</label>
            <input
              id="fin-goal-notes"
              type="text"
              className="fin-input"
              placeholder="Ex.: CDB liquidez diária, aporte todo dia 5…"
              maxLength={200}
              value={draft.notes}
              onChange={(e) => setDraft((p) => ({ ...p, notes: e.target.value }))}
            />
          </div>

          {error && (
            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--danger)' }} role="alert">
              {error}
            </p>
          )}

          <div className="fin-modal-foot">
            <div className="fin-modal-foot-left">
              {draft.editingId && onDelete && (
                <button
                  type="button"
                  className="fin-btn-danger"
                  onClick={() => onDelete(draft.editingId!)}
                >
                  <TrashIcon size={14} />
                  <span>Excluir</span>
                </button>
              )}
            </div>
            <div className="fin-modal-foot-right">
              <button type="button" className="spec-ghost-btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="spec-primary-btn">
                {draft.editingId ? 'Salvar' : 'Criar meta'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─────────────────────────── Category Budgets Card ─────────────────────────── */

export function CategoryBudgetsCard({
  data,
  byCategory,
  readOnly,
  onSetCategoryBudget,
}: {
  data: FinancesData;
  byCategory: readonly CategoryBreakdown[];
  readOnly: boolean;
  onSetCategoryBudget: (category: FinanceCategory, cents: number) => void;
}) {
  const [editingCat, setEditingCat] = useState<FinanceCategory | null>(null);
  const [inputVal, setInputVal] = useState('');

  const spentMap = new Map(byCategory.map((b) => [b.category, b.amountCents]));
  const budgets = data.categoryBudgets ?? {};
  const expenseCategories = FINANCE_CATEGORIES.filter((c) => c.flow === 'expense');

  const startEdit = (catId: FinanceCategory) => {
    const existing = budgets[catId];
    setEditingCat(catId);
    setInputVal(existing ? formatCentsForInput(existing, data.currency) : '');
  };

  const commitEdit = (catId: FinanceCategory) => {
    const cents = parseMoneyInputToCents(inputVal);
    onSetCategoryBudget(catId, cents);
    setEditingCat(null);
    setInputVal('');
  };

  const configuredCount = Object.keys(budgets).length;

  return (
    <section className="fin-panel-card" aria-label="Orçamento por categoria">
      <div className="fin-card-head">
        <h3 className="fin-card-title">Orçamento por categoria</h3>
        <span className="fin-card-subtitle">
          {configuredCount > 0
            ? `${configuredCount} ${configuredCount === 1 ? 'limite ativo' : 'limites ativos'}`
            : 'Defina tetos mensais por categoria'}
        </span>
      </div>

      <div className="fin-cat-budget-list">
        {expenseCategories.map((cat) => {
          const spent = spentMap.get(cat.id) ?? 0;
          const limit = budgets[cat.id] ?? 0;
          const pct = limit > 0 ? Math.round((spent / limit) * 100) : null;
          const stateClass =
            pct !== null ? (pct > 100 ? ' is-over' : pct >= 85 ? ' is-warn' : '') : '';
          const isEditing = editingCat === cat.id;

          if (spent === 0 && limit === 0 && !isEditing && configuredCount >= 4) {
            return null;
          }

          return (
            <div key={cat.id} className="fin-cat-budget-row">
              <div className="fin-cat-budget-top">
                <span className="fin-cat-bar-name">
                  <span
                    className="fin-cat-dot"
                    style={{ background: cat.color }}
                    aria-hidden="true"
                  />
                  <span>{cat.label}</span>
                </span>

                {isEditing ? (
                  <form
                    className="fin-cat-budget-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitEdit(cat.id);
                    }}
                  >
                    <input
                      type="text"
                      inputMode="decimal"
                      className="fin-input fin-input--compact"
                      placeholder="0 = sem teto"
                      autoFocus
                      value={inputVal}
                      onChange={(e) => setInputVal(e.target.value)}
                    />
                    <button type="submit" className="spec-primary-btn fin-btn-xs">
                      <CheckIcon size={12} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setEditingCat(null)}
                      aria-label="Cancelar"
                    >
                      <CloseIcon size={12} />
                    </button>
                  </form>
                ) : (
                  <div className="fin-cat-budget-vals">
                    <span className={`fin-cat-budget-nums${stateClass}`}>
                      {formatMoney(spent, data.currency)}
                      {limit > 0 && (
                        <span className="fin-cat-budget-cap">
                          {' '}
                          / {formatMoney(limit, data.currency)} ({pct}%)
                        </span>
                      )}
                    </span>
                    {!readOnly && (
                      <button
                        type="button"
                        className="fin-cat-budget-edit-btn"
                        onClick={() => startEdit(cat.id)}
                        title={limit > 0 ? `Editar teto de ${cat.label}` : `Definir teto para ${cat.label}`}
                      >
                        {limit > 0 ? 'Editar' : '+ Teto'}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {limit > 0 && pct !== null && (
                <div className="fin-budget-track" aria-hidden="true">
                  <div
                    className={`fin-budget-fill${stateClass}`}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ─────────────────────────── Contas & Metas Hub View ─────────────────────────── */

export function AccountsAndGoalsView({
  data,
  portfolio,
  todayIso,
  monthName,
  readOnly,
  onSaveAccount,
  onDeleteAccount,
  onSaveGoal,
  onDeleteGoal,
  onContributeGoal,
}: {
  data: FinancesData;
  portfolio: AccountsPortfolioSummary;
  todayIso: string;
  monthName: string;
  readOnly: boolean;
  onSaveAccount: (account: FinanceAccount) => void;
  onDeleteAccount: (id: string) => void;
  onSaveGoal: (goal: FinanceGoal) => void;
  onDeleteGoal: (id: string) => void;
  onContributeGoal: (goalId: string, deltaCents: number) => void;
}) {
  const [accountDraft, setAccountDraft] = useState<AccountDraft | null>(null);
  const [goalDraft, setGoalDraft] = useState<GoalDraft | null>(null);
  const [customGoalId, setCustomGoalId] = useState<string | null>(null);
  const [customDeltaText, setCustomDeltaText] = useState('');

  const goals = data.goals ?? [];
  const totalSavedInGoals = goals.reduce((sum, g) => sum + g.currentCents, 0);
  const totalTargetInGoals = goals.reduce((sum, g) => sum + g.targetCents, 0);

  return (
    <div className="fin-hub-stack">
      {/* Portfolio overview KPIs */}
      <div className="fin-summary-kpis">
        <div className="fin-kpi-card">
          <span className="fin-kpi-label">Saldo em contas</span>
          <span className="fin-kpi-value">
            {formatMoney(portfolio.totalAssetsCents, data.currency)}
          </span>
          <span className="fin-kpi-sub">
            {portfolio.accounts.filter((a) => a.account.type !== 'credit').length} conta(s) ativa(s)
          </span>
        </div>

        <div className="fin-kpi-card">
          <span className="fin-kpi-label">Faturas do mês</span>
          <span className="fin-kpi-value">
            {formatMoney(portfolio.totalCreditStatementCents, data.currency)}
          </span>
          <span className={`fin-kpi-sub${portfolio.totalCreditStatementCents > 0 ? ' is-warn' : ''}`}>
            {portfolio.accounts.filter((a) => a.account.type === 'credit').length} cartão(ões) · {monthName}
          </span>
        </div>

        <div className="fin-kpi-card">
          <span className="fin-kpi-label">Patrimônio líquido</span>
          <span className={`fin-kpi-value${portfolio.netWorthCents < 0 ? ' is-neg' : ''}`}>
            {formatMoney(portfolio.netWorthCents, data.currency)}
          </span>
          <span className="fin-kpi-sub">Contas − faturas do mês</span>
        </div>

        <div className="fin-kpi-card">
          <span className="fin-kpi-label">Total em metas</span>
          <span className="fin-kpi-value">
            {formatMoney(totalSavedInGoals, data.currency)}
          </span>
          <span className="fin-kpi-sub">
            {totalTargetInGoals > 0
              ? `${Math.min(100, Math.round((totalSavedInGoals / totalTargetInGoals) * 100))}% de ${formatMoney(totalTargetInGoals, data.currency)}`
              : `${goals.length} meta(s)`}
          </span>
        </div>
      </div>

      {/* Accounts & Credit Cards section */}
      <section className="fin-panel-card" aria-label="Contas e cartões de crédito">
        <div className="fin-card-head">
          <div>
            <h3 className="fin-card-title">Contas & Cartões</h3>
            <span className="fin-card-subtitle">
              Acompanhe saldos, faturas mensais e limite usado em cada cartão
            </span>
          </div>
          {!readOnly && (
            <button
              type="button"
              className="spec-primary-btn"
              onClick={() => setAccountDraft(createAccountDraft(data.currency))}
            >
              <PlusIcon size={14} />
              <span>Nova conta</span>
            </button>
          )}
        </div>

        {portfolio.accounts.length === 0 ? (
          <div className="fin-empty-box">
            <p className="fin-empty-title">Organize suas contas bancárias e cartões</p>
            <p className="fin-empty-desc">
              Vincule assinaturas, gastos e receitas a uma conta ou cartão para ver faturas e saldo atualizado automaticamente.
            </p>
            {!readOnly && (
              <div className="fin-quick-presets">
                {ACCOUNT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.name}
                    type="button"
                    className="fin-quick-preset-btn"
                    onClick={() => setAccountDraft(createAccountDraft(data.currency, undefined, tpl))}
                  >
                    <span className="fin-cat-dot" style={{ background: tpl.color }} aria-hidden="true" />
                    <span>+ {tpl.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="fin-cards-grid">
            {portfolio.accounts.map((entry) => {
              const { account } = entry;
              const typeMeta = getAccountTypeMeta(account.type);
              const isCredit = account.type === 'credit';
              const accent = account.color || typeMeta.color;
              const limitState =
                entry.limitPercent !== null
                  ? entry.limitPercent >= 95
                    ? ' is-over'
                    : entry.limitPercent >= 75
                      ? ' is-warn'
                      : ''
                  : '';

              return (
                <article
                  key={account.id}
                  className="fin-account-card"
                  style={{ '--fin-acc-accent': accent } as React.CSSProperties}
                >
                  <div className="fin-account-head">
                    <div className="fin-account-id">
                      <span className="fin-account-icon" style={{ background: accent }}>
                        {isCredit ? <CreditCardIcon size={14} /> : <WalletIcon size={14} />}
                      </span>
                      <div>
                        <div className="fin-account-name">{account.name}</div>
                        <div className="fin-account-type">
                          {typeMeta.label}
                          {isCredit && account.dueDay ? ` · vence dia ${account.dueDay}` : ''}
                        </div>
                      </div>
                    </div>

                    {!readOnly && (
                      <button
                        type="button"
                        className="fin-row-action-btn"
                        onClick={() => setAccountDraft(createAccountDraft(data.currency, account))}
                        aria-label={`Editar ${account.name}`}
                        title="Editar conta"
                      >
                        <EditIcon size={14} />
                      </button>
                    )}
                  </div>

                  {isCredit ? (
                    <div className="fin-account-body">
                      <div className="fin-account-metric-row">
                        <div>
                          <span className="fin-account-metric-label">Fatura ({monthName})</span>
                          <span className="fin-account-metric-val">
                            {formatMoney(entry.statementCents, data.currency)}
                          </span>
                        </div>
                        {entry.availableLimitCents !== null && (
                          <div style={{ textAlign: 'right' }}>
                            <span className="fin-account-metric-label">Disponível</span>
                            <span className="fin-account-metric-sub">
                              {formatMoney(entry.availableLimitCents, data.currency)}
                            </span>
                          </div>
                        )}
                      </div>

                      {entry.limitPercent !== null && account.creditLimitCents && (
                        <div className="fin-account-meter">
                          <div className="fin-budget-track" aria-hidden="true">
                            <div
                              className={`fin-budget-fill${limitState}`}
                              style={{ width: `${Math.min(100, entry.limitPercent)}%` }}
                            />
                          </div>
                          <span className="fin-account-meta-line">
                            {entry.limitPercent}% do limite ({formatMoney(account.creditLimitCents, data.currency)})
                            {account.closingDay ? ` · fecha dia ${account.closingDay}` : ''}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="fin-account-body">
                      <div className="fin-account-metric-row">
                        <div>
                          <span className="fin-account-metric-label">Saldo atual</span>
                          <span
                            className={`fin-account-metric-val${
                              entry.currentBalanceCents < 0 ? ' is-neg' : ''
                            }`}
                          >
                            {formatMoney(entry.currentBalanceCents, data.currency)}
                          </span>
                        </div>
                        {entry.projectedBalanceCents !== entry.currentBalanceCents && (
                          <div style={{ textAlign: 'right' }}>
                            <span className="fin-account-metric-label">Previsto mês</span>
                            <span className="fin-account-metric-sub">
                              {formatMoney(entry.projectedBalanceCents, data.currency)}
                            </span>
                          </div>
                        )}
                      </div>
                      {(entry.monthInflowCents > 0 || entry.monthOutflowCents > 0) && (
                        <span className="fin-account-meta-line">
                          {entry.monthInflowCents > 0 && (
                            <span className="fin-pos-text">
                              +{formatMoney(entry.monthInflowCents, data.currency)}
                            </span>
                          )}
                          {entry.monthInflowCents > 0 && entry.monthOutflowCents > 0 ? ' · ' : ''}
                          {entry.monthOutflowCents > 0 && (
                            <span>−{formatMoney(entry.monthOutflowCents, data.currency)}</span>
                          )}
                          {' · '}
                          {entry.itemCount} {entry.itemCount === 1 ? 'lançamento' : 'lançamentos'}
                        </span>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Savings Goals / Caixinhas section */}
      <section className="fin-panel-card" aria-label="Metas e reservas">
        <div className="fin-card-head">
          <div>
            <h3 className="fin-card-title">Metas & Reservas</h3>
            <span className="fin-card-subtitle">
              Caixinhas para reserva de emergência, viagens e objetivos de médio prazo
            </span>
          </div>
          {!readOnly && (
            <button
              type="button"
              className="spec-primary-btn"
              onClick={() => setGoalDraft(createGoalDraft(data.currency))}
            >
              <PlusIcon size={14} />
              <span>Nova meta</span>
            </button>
          )}
        </div>

        {goals.length === 0 ? (
          <div className="fin-empty-box">
            <p className="fin-empty-title">Crie metas para acompanhar suas reservas</p>
            <p className="fin-empty-desc">
              Defina o objetivo, registre aportes em 1 clique e veja quanto guardar por mês para atingir o prazo.
            </p>
            {!readOnly && (
              <div className="fin-quick-presets">
                {GOAL_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.name}
                    type="button"
                    className="fin-quick-preset-btn"
                    onClick={() => setGoalDraft(createGoalDraft(data.currency, undefined, tpl))}
                  >
                    <span>{tpl.icon}</span>
                    <span>+ {tpl.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="fin-cards-grid">
            {goals.map((goal) => {
              const prog = getGoalProgress(goal, todayIso);
              const accent = goal.color || '#16A34A';
              const isCustomOpen = customGoalId === goal.id;

              return (
                <article
                  key={goal.id}
                  className={`fin-goal-card${prog.completed ? ' is-completed' : ''}`}
                >
                  <div className="fin-account-head">
                    <div className="fin-account-id">
                      <span
                        className="fin-goal-emoji"
                        style={{ background: `${accent}1A`, color: accent }}
                        aria-hidden="true"
                      >
                        {goal.icon || '🎯'}
                      </span>
                      <div>
                        <div className="fin-account-name">
                          {goal.name}
                          {prog.completed && (
                            <span className="fin-row-tag fin-row-tag--done">Concluída ✓</span>
                          )}
                        </div>
                        <div className="fin-account-type">
                          {prog.suggestedMonthlyCents
                            ? `Sugestão: ${formatMoney(prog.suggestedMonthlyCents, data.currency)}/mês`
                            : goal.deadline
                              ? `Prazo: ${goal.deadline.split('-').reverse().join('/')}`
                              : goal.notes || 'Sem prazo definido'}
                        </div>
                      </div>
                    </div>

                    {!readOnly && (
                      <button
                        type="button"
                        className="fin-row-action-btn"
                        onClick={() => setGoalDraft(createGoalDraft(data.currency, goal))}
                        aria-label={`Editar meta ${goal.name}`}
                        title="Editar meta"
                      >
                        <EditIcon size={14} />
                      </button>
                    )}
                  </div>

                  <div className="fin-goal-progress-head">
                    <strong>{formatMoney(goal.currentCents, data.currency)}</strong>
                    <span>
                      de {formatMoney(goal.targetCents, data.currency)} · <strong>{prog.percent}%</strong>
                    </span>
                  </div>

                  <PoreMeter
                    done={goal.currentCents}
                    total={Math.max(1, goal.targetCents)}
                    label={`${prog.percent}% da meta ${goal.name}`}
                  />

                  {!readOnly && (
                    <div className="fin-goal-actions">
                      {isCustomOpen ? (
                        <form
                          className="fin-goal-custom-form"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const delta = parseSignedMoneyInputToCents(customDeltaText);
                            if (delta !== 0) {
                              onContributeGoal(goal.id, delta);
                            }
                            setCustomGoalId(null);
                            setCustomDeltaText('');
                          }}
                        >
                          <input
                            type="text"
                            inputMode="decimal"
                            className="fin-input fin-input--compact"
                            placeholder="Ex.: 250 ou -100"
                            autoFocus
                            value={customDeltaText}
                            onChange={(e) => setCustomDeltaText(e.target.value)}
                          />
                          <button type="submit" className="spec-primary-btn fin-btn-xs">
                            Aplicar
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => setCustomGoalId(null)}
                            aria-label="Cancelar"
                          >
                            <CloseIcon size={12} />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="fin-goal-chip"
                            onClick={() => onContributeGoal(goal.id, 50_00)}
                          >
                            +50
                          </button>
                          <button
                            type="button"
                            className="fin-goal-chip"
                            onClick={() => onContributeGoal(goal.id, 100_00)}
                          >
                            +100
                          </button>
                          <button
                            type="button"
                            className="fin-goal-chip"
                            onClick={() => onContributeGoal(goal.id, 500_00)}
                          >
                            +500
                          </button>
                          <button
                            type="button"
                            className="fin-goal-chip fin-goal-chip--accent"
                            onClick={() => {
                              setCustomGoalId(goal.id);
                              setCustomDeltaText('');
                            }}
                          >
                            Aportar / Resgatar
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {accountDraft && (
        <FinanceAccountModal
          draft={accountDraft}
          currency={data.currency}
          onSave={(acc) => {
            onSaveAccount(acc);
            setAccountDraft(null);
          }}
          onDelete={(id) => {
            onDeleteAccount(id);
            setAccountDraft(null);
          }}
          onClose={() => setAccountDraft(null)}
        />
      )}

      {goalDraft && (
        <FinanceGoalModal
          draft={goalDraft}
          currency={data.currency}
          onSave={(goal) => {
            onSaveGoal(goal);
            setGoalDraft(null);
          }}
          onDelete={(id) => {
            onDeleteGoal(id);
            setGoalDraft(null);
          }}
          onClose={() => setGoalDraft(null)}
        />
      )}
    </div>
  );
}
