import { useState } from 'react';
import {
  DEFAULT_BUDGET_RULE,
  EXPENSE_NATURE_META,
  FINANCE_CATEGORIES,
  formatCentsForInput,
  parseMoneyInputToCents,
  type BudgetRule,
  type CategoryBreakdown,
  type FinanceCategory,
  type FinancesData,
  type InstallmentProgress,
} from '../../lib/finances';
import type {
  BudgetRuleBreakdown,
  YearlyProjectionPoint,
} from '../../lib/financesAnalytics';
import { FinanceBadge } from '../FinanceBadge';
import { CheckIcon, CloseIcon, SparklesIcon } from '../Icons';
import { PoreMeter } from '../PoreMeter';
import { YearlyProjectionChart, formatDisplayMoney } from './FinancesCharts';

export function FinancesPlanningTab({
  data,
  monthName,
  byCategory,
  avgByCategory,
  budgetRuleBreakdown,
  yearlyProjection,
  activeInstallments,
  readOnly,
  onSetCategoryBudget,
  onSetBudgetRule,
  onSetMonthlyBudget,
}: {
  data: FinancesData;
  monthName: string;
  byCategory: readonly CategoryBreakdown[];
  avgByCategory: Partial<Record<FinanceCategory, number>>;
  budgetRuleBreakdown: BudgetRuleBreakdown;
  yearlyProjection: readonly YearlyProjectionPoint[];
  activeInstallments: readonly InstallmentProgress[];
  readOnly: boolean;
  onSetCategoryBudget: (category: FinanceCategory, cents: number) => void;
  onSetBudgetRule: (rule: BudgetRule) => void;
  onSetMonthlyBudget: (cents: number) => void;
}) {
  const [editingCat, setEditingCat] = useState<FinanceCategory | null>(null);
  const [catInput, setCatInput] = useState('');
  const [editingGlobal, setEditingGlobal] = useState(false);
  const [globalInput, setGlobalInput] = useState('');
  const [editingRule, setEditingRule] = useState(false);
  const [ruleDraft, setRuleDraft] = useState<BudgetRule>(data.budgetRule ?? DEFAULT_BUDGET_RULE);

  const cur = data.currency;
  const hide = data.hideValues;
  const budgets = data.categoryBudgets ?? {};
  const spentMap = new Map(byCategory.map((b) => [b.category, b.amountCents]));
  const expenseCategories = FINANCE_CATEGORIES.filter((c) => c.flow === 'expense');

  const totalConfigured = Object.values(budgets).reduce((s, v) => s + (v ?? 0), 0);
  const totalSpent = byCategory.reduce((s, b) => s + b.amountCents, 0);
  const ruleSum = ruleDraft.essentialPct + ruleDraft.lifestylePct + ruleDraft.savingsPct;

  return (
    <div className="fin-hub-stack">
      {/* Global Budget & 50/30/20 Rule */}
      <div className="fin-bento-main fin-bento-main--equal">
        <section className="fin-panel-card" aria-label="Regra 50/30/20">
          <div className="fin-card-head">
            <div>
              <h3 className="fin-card-title">
                Regra {budgetRuleBreakdown.rule.essentialPct}/{budgetRuleBreakdown.rule.lifestylePct}/{budgetRuleBreakdown.rule.savingsPct}
              </h3>
              <span className="fin-card-subtitle">
                Distribuição ideal entre essenciais, estilo de vida e futuro ({monthName})
              </span>
            </div>
            {!readOnly && (
              <button
                type="button"
                className="fin-link-btn"
                onClick={() => {
                  setRuleDraft(data.budgetRule ?? DEFAULT_BUDGET_RULE);
                  setEditingRule((v) => !v);
                }}
              >
                {editingRule ? 'Fechar' : 'Personalizar %'}
              </button>
            )}
          </div>

          {editingRule && !readOnly && (
            <form
              className="fin-rule-editor"
              onSubmit={(e) => {
                e.preventDefault();
                if (ruleSum === 100) {
                  onSetBudgetRule(ruleDraft);
                  setEditingRule(false);
                }
              }}
            >
              <label>
                Essenciais (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  className="fin-input fin-input--compact"
                  value={ruleDraft.essentialPct}
                  onChange={(e) =>
                    setRuleDraft((p) => ({ ...p, essentialPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }))
                  }
                />
              </label>
              <label>
                Estilo (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  className="fin-input fin-input--compact"
                  value={ruleDraft.lifestylePct}
                  onChange={(e) =>
                    setRuleDraft((p) => ({ ...p, lifestylePct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }))
                  }
                />
              </label>
              <label>
                Futuro (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  className="fin-input fin-input--compact"
                  value={ruleDraft.savingsPct}
                  onChange={(e) =>
                    setRuleDraft((p) => ({ ...p, savingsPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }))
                  }
                />
              </label>
              <button type="submit" className="spec-primary-btn fin-btn-xs" disabled={ruleSum !== 100}>
                {ruleSum === 100 ? 'Salvar' : `Soma ${ruleSum}%`}
              </button>
            </form>
          )}

          {/* Stacked visual bar */}
          <div className="fin-split-track" style={{ height: 12 }} aria-hidden="true">
            {budgetRuleBreakdown.buckets.map((b) => {
              const meta = EXPENSE_NATURE_META.find((m) => m.id === b.id)!;
              const width = b.actualPctOfTotal;
              if (width <= 0) return null;
              return (
                <span
                  key={b.id}
                  className="fin-split-seg"
                  style={{ width: `${width}%`, background: meta.color }}
                />
              );
            })}
          </div>

          <div className="fin-rule-buckets">
            {budgetRuleBreakdown.buckets.map((b) => {
              const meta = EXPENSE_NATURE_META.find((m) => m.id === b.id)!;
              return (
                <div key={b.id} className="fin-rule-bucket-card">
                  <div className="fin-rule-bucket-head">
                    <span className="fin-cat-bar-name">
                      <span className="fin-cat-dot" style={{ background: meta.color }} />
                      <strong>{b.label}</strong>
                    </span>
                    <span className={`fin-rule-status fin-rule-status--${b.status}`}>
                      {b.actualPctOfIncome !== null ? `${b.actualPctOfIncome}%` : `${b.actualPctOfTotal}%`} / meta {b.targetPct}%
                    </span>
                  </div>
                  <div className="fin-rule-bucket-vals">
                    <strong>{formatDisplayMoney(b.actualCents, cur, hide)}</strong>
                    {b.targetCents !== null && (
                      <span className="fin-compact-sub">
                        Ideal: {formatDisplayMoney(b.targetCents, cur, hide)}
                      </span>
                    )}
                  </div>
                  <div className="fin-budget-track">
                    <div
                      className="fin-budget-fill"
                      style={{
                        width: `${Math.min(100, b.actualPctOfIncome !== null ? (b.actualPctOfIncome / Math.max(1, b.targetPct)) * 100 : b.actualPctOfTotal)}%`,
                        background:
                          b.status === 'over' ? 'var(--danger)' : b.status === 'warn' ? 'var(--warn)' : meta.color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Category Ceilings Card */}
        <section className="fin-panel-card" aria-label="Orçamento por categoria">
          <div className="fin-card-head">
            <div>
              <h3 className="fin-card-title">Orçamento global & por categoria</h3>
              <span className="fin-card-subtitle">
                Soma dos tetos: {formatDisplayMoney(totalConfigured, cur, hide)} · Gasto atual:{' '}
                {formatDisplayMoney(totalSpent, cur, hide)}
              </span>
            </div>

            {!readOnly && !editingGlobal && (
              <button
                type="button"
                className="fin-mini-pill-btn"
                onClick={() => {
                  setGlobalInput(
                    data.monthlyBudgetCents ? formatCentsForInput(data.monthlyBudgetCents, cur) : '',
                  );
                  setEditingGlobal(true);
                }}
              >
                {data.monthlyBudgetCents
                  ? `Teto global: ${formatDisplayMoney(data.monthlyBudgetCents, cur, hide)}`
                  : '+ Teto global'}
              </button>
            )}
          </div>

          {editingGlobal && !readOnly && (
            <form
              className="fin-cat-budget-form"
              style={{ marginBottom: 4 }}
              onSubmit={(e) => {
                e.preventDefault();
                onSetMonthlyBudget(parseMoneyInputToCents(globalInput));
                setEditingGlobal(false);
              }}
            >
              <input
                type="text"
                inputMode="decimal"
                className="fin-input fin-input--compact"
                placeholder="Orçamento mensal global (0 = remover)"
                autoFocus
                value={globalInput}
                onChange={(e) => setGlobalInput(e.target.value)}
              />
              <button type="submit" className="spec-primary-btn fin-btn-xs">
                Salvar
              </button>
              <button type="button" className="icon-btn" onClick={() => setEditingGlobal(false)} aria-label="Cancelar">
                <CloseIcon size={12} />
              </button>
            </form>
          )}

          <div className="fin-cat-budget-list">
            {expenseCategories.map((cat) => {
              const spent = spentMap.get(cat.id) ?? 0;
              const limit = budgets[cat.id] ?? 0;
              const suggestion = avgByCategory[cat.id];
              const pct = limit > 0 ? Math.round((spent / limit) * 100) : null;
              const stateClass = pct !== null ? (pct > 100 ? ' is-over' : pct >= 85 ? ' is-warn' : '') : '';
              const isEditing = editingCat === cat.id;

              return (
                <div key={cat.id} className="fin-cat-budget-row">
                  <div className="fin-cat-budget-top">
                    <span className="fin-cat-bar-name">
                      <span className="fin-cat-dot" style={{ background: cat.color }} />
                      <span>{cat.label}</span>
                    </span>

                    {isEditing ? (
                      <form
                        className="fin-cat-budget-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          onSetCategoryBudget(cat.id, parseMoneyInputToCents(catInput));
                          setEditingCat(null);
                        }}
                      >
                        <input
                          type="text"
                          inputMode="decimal"
                          className="fin-input fin-input--compact"
                          placeholder="0 = remover"
                          autoFocus
                          value={catInput}
                          onChange={(e) => setCatInput(e.target.value)}
                        />
                        <button type="submit" className="spec-primary-btn fin-btn-xs">
                          <CheckIcon size={12} />
                        </button>
                        <button type="button" className="icon-btn" onClick={() => setEditingCat(null)} aria-label="Cancelar">
                          <CloseIcon size={12} />
                        </button>
                      </form>
                    ) : (
                      <div className="fin-cat-budget-vals">
                        {!readOnly && suggestion && limit === 0 && (
                          <button
                            type="button"
                            className="fin-suggest-btn"
                            title="Aplicar média arredondada dos últimos 3 meses"
                            onClick={() => onSetCategoryBudget(cat.id, suggestion)}
                          >
                            <SparklesIcon size={12} />
                            <span>Sugerir {formatDisplayMoney(suggestion, cur, hide)}</span>
                          </button>
                        )}
                        <span className={`fin-cat-budget-nums${stateClass}`}>
                          {formatDisplayMoney(spent, cur, hide)}
                          {limit > 0 && (
                            <span className="fin-cat-budget-cap">
                              {' '}/ {formatDisplayMoney(limit, cur, hide)} ({pct}%)
                            </span>
                          )}
                        </span>
                        {!readOnly && (
                          <button
                            type="button"
                            className="fin-cat-budget-edit-btn"
                            onClick={() => {
                              setEditingCat(cat.id);
                              setCatInput(limit > 0 ? formatCentsForInput(limit, cur) : '');
                            }}
                          >
                            {limit > 0 ? 'Editar' : '+ Teto'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {limit > 0 && pct !== null && (
                    <div className="fin-budget-track">
                      <div className={`fin-budget-fill${stateClass}`} style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* 12-Month Rolling Projection */}
      <section className="fin-panel-card" aria-label="Projeção de 12 meses">
        <div className="fin-card-head">
          <div>
            <h3 className="fin-card-title">Projeção financeira de 12 meses</h3>
            <span className="fin-card-subtitle">
              Considera receitas e despesas recorrentes + término automático de parcelas
            </span>
          </div>
        </div>

        <YearlyProjectionChart points={yearlyProjection} currency={cur} hideValues={hide} />

        <div className="fin-proj-table-wrap" role="region" aria-label="Projeção mês a mês" tabIndex={0}>
          <table className="fin-proj-table">
            <thead>
              <tr>
                <th>Mês</th>
                <th>Entradas</th>
                <th>Saídas</th>
                <th>Saldo</th>
                <th>Patrimônio proj.</th>
                <th>Alívio parcelas</th>
              </tr>
            </thead>
            <tbody>
              {yearlyProjection.map((p) => (
                <tr key={p.key}>
                  <td><strong>{p.fullLabel}</strong></td>
                  <td className="fin-pos-text">{formatDisplayMoney(p.incomeCents, cur, hide)}</td>
                  <td>{formatDisplayMoney(p.expenseCents, cur, hide)}</td>
                  <td className={p.netCents < 0 ? 'is-neg' : 'fin-pos-text'}>
                    {p.netCents > 0 && !hide ? '+' : ''}
                    {formatDisplayMoney(p.netCents, cur, hide)}
                  </td>
                  <td><strong>{formatDisplayMoney(p.cumulativeNetWorthCents, cur, hide)}</strong></td>
                  <td>
                    {p.reliefCents > 0 ? (
                      <span className="fin-row-tag fin-row-tag--income">
                        −{formatDisplayMoney(p.reliefCents, cur, hide)}/mês
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Active Installments Payoff Timeline */}
      <section className="fin-panel-card" aria-label="Parcelamentos em andamento">
        <div className="fin-card-head">
          <h3 className="fin-card-title">Quitação de parcelamentos</h3>
          <span className="fin-card-subtitle">
            {activeInstallments.length > 0
              ? `Saldo total restante: ${formatDisplayMoney(
                  activeInstallments.reduce((s, p) => s + p.remainingCents, 0),
                  cur,
                  hide,
                )}`
              : 'Nenhum parcelamento ativo'}
          </span>
        </div>

        {activeInstallments.length === 0 ? (
          <div className="fin-inline-empty">
            Compras marcadas como parceladas aparecem aqui com saldo restante e previsão de quitação.
          </div>
        ) : (
          <div className="fin-inst-list">
            {activeInstallments.map((prog) => (
              <div key={prog.item.id} className="fin-inst-card">
                <div className="fin-inst-head">
                  <div className="fin-inst-left">
                    <FinanceBadge item={prog.item} size="sm" />
                    <div>
                      <div className="fin-inst-name">{prog.item.name}</div>
                      <div className="fin-inst-meta">
                        {prog.paidCount}/{prog.totalInstallments} pagas · quita em {prog.payoffLabel} · alívio de{' '}
                        {formatDisplayMoney(prog.item.amountCents, cur, hide)}/mês
                      </div>
                    </div>
                  </div>
                  <span className="fin-inst-remaining">
                    Faltam {formatDisplayMoney(prog.remainingCents, cur, hide)}
                  </span>
                </div>
                <PoreMeter
                  done={prog.paidCount}
                  total={prog.totalInstallments}
                  label={`${prog.paidCount} de ${prog.totalInstallments} parcelas pagas`}
                />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
