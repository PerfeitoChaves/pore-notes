import { ModalPresence } from '../ModalPresence';
import { useState } from 'react';
import {
  formatShortDateLabelPt,
  getGoalProgress,
  type FinanceGoal,
  type FinancesData,
} from '../../lib/finances';
import { EditIcon, PlusIcon, TrashIcon } from '../Icons';
import { PoreMeter } from '../PoreMeter';
import { GoalProgressRing, formatDisplayMoney } from './FinancesCharts';
import {
  FinanceGoalModal,
  GOAL_TEMPLATES,
  GoalContributionModal,
  createGoalDraft,
  type GoalDraft,
} from './FinancesModals';

export function FinancesGoalsTab({
  data,
  todayIso,
  readOnly,
  onSaveGoal,
  onDeleteGoal,
  onContributeGoal,
  onDeleteGoalEntry,
}: {
  data: FinancesData;
  todayIso: string;
  readOnly: boolean;
  onSaveGoal: (goal: FinanceGoal) => void;
  onDeleteGoal: (id: string) => void;
  onContributeGoal: (
    goalId: string,
    deltaCents: number,
    options?: { date?: string; note?: string; accountId?: string },
  ) => void;
  onDeleteGoalEntry: (goalId: string, entryId: string) => void;
}) {
  const [goalDraft, setGoalDraft] = useState<GoalDraft | null>(null);
  const [contribGoal, setContribGoal] = useState<FinanceGoal | null>(null);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  const cur = data.currency;
  const hide = data.hideValues;
  const goals = data.goals ?? [];
  const accounts = data.accounts ?? [];
  const accMap = new Map(accounts.map((a) => [a.id, a.name]));

  const totalSaved = goals.reduce((s, g) => s + g.currentCents, 0);
  const totalTarget = goals.reduce((s, g) => s + g.targetCents, 0);
  const overallPct = totalTarget > 0 ? Math.min(100, Math.round((totalSaved / totalTarget) * 100)) : 0;
  const monthlySuggestedTotal = goals.reduce((s, g) => {
    const p = getGoalProgress(g, todayIso);
    return s + (p.suggestedMonthlyCents ?? 0);
  }, 0);

  return (
    <div className="fin-hub-stack">
      <div className="fin-metric-strip">
        <div className="fin-metric-cell">
          <span className="fin-kpi-label">Total guardado</span>
          <span className="fin-kpi-value fin-pos-text">{formatDisplayMoney(totalSaved, cur, hide)}</span>
          <span className="fin-kpi-sub">{goals.length} meta(s) ativa(s)</span>
        </div>
        <div className="fin-metric-cell">
          <span className="fin-kpi-label">Objetivo total</span>
          <span className="fin-kpi-value">{formatDisplayMoney(totalTarget, cur, hide)}</span>
          <span className="fin-kpi-sub">
            Faltam {formatDisplayMoney(Math.max(0, totalTarget - totalSaved), cur, hide)}
          </span>
        </div>
        <div className="fin-metric-cell">
          <span className="fin-kpi-label">Progresso geral</span>
          <span className="fin-kpi-value">{overallPct}%</span>
          <span className="fin-kpi-sub">
            {goals.filter((g) => g.currentCents >= g.targetCents).length} concluída(s)
          </span>
        </div>
        <div className="fin-metric-cell">
          <span className="fin-kpi-label">Ritmo mensal sugerido</span>
          <span className="fin-kpi-value">
            {monthlySuggestedTotal > 0 ? formatDisplayMoney(monthlySuggestedTotal, cur, hide) : '—'}
          </span>
          <span className="fin-kpi-sub">Soma das metas com prazo</span>
        </div>
      </div>

      <section className="fin-panel-card" aria-label="Metas e reservas">
        <div className="fin-card-head">
          <div>
            <h3 className="fin-card-title">Metas & Reservas (Caixinhas)</h3>
            <span className="fin-card-subtitle">
              Registre aportes e resgates com histórico completo e acompanhe o prazo
            </span>
          </div>
          {!readOnly && (
            <button
              type="button"
              className="spec-primary-btn"
              onClick={() => setGoalDraft(createGoalDraft(cur))}
            >
              <PlusIcon size={14} />
              <span>Nova meta</span>
            </button>
          )}
        </div>

        {goals.length === 0 ? (
          <div className="fin-empty-box">
            <p className="fin-empty-title">Crie metas para organizar seus objetivos</p>
            <p className="fin-empty-desc">
              Defina o valor alvo, prazo e registre aportes com histórico em 1 clique.
            </p>
            {!readOnly && (
              <div className="fin-quick-presets">
                {GOAL_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.name}
                    type="button"
                    className="fin-quick-preset-btn"
                    onClick={() => setGoalDraft(createGoalDraft(cur, undefined, tpl))}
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
              const history = goal.history ?? [];
              const showHistory = expandedHistoryId === goal.id;

              return (
                <article
                  key={goal.id}
                  className={`fin-goal-card${prog.completed ? ' is-completed' : ''}`}
                >
                  <div className="fin-account-head">
                    <div className="fin-account-id">
                      <GoalProgressRing
                        percent={prog.percent}
                        color={accent}
                        icon={goal.icon || '🎯'}
                        size={52}
                      />
                      <div>
                        <div className="fin-account-name">
                          {goal.name}
                          {prog.completed && (
                            <span className="fin-row-tag fin-row-tag--done">Concluída ✓</span>
                          )}
                        </div>
                        <div className="fin-account-type">
                          {prog.suggestedMonthlyCents
                            ? `Sugestão: ${formatDisplayMoney(prog.suggestedMonthlyCents, cur, hide)}/mês`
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
                        onClick={() => setGoalDraft(createGoalDraft(cur, goal))}
                        aria-label={`Editar meta ${goal.name}`}
                      >
                        <EditIcon size={14} />
                      </button>
                    )}
                  </div>

                  <div className="fin-goal-progress-head">
                    <strong>{formatDisplayMoney(goal.currentCents, cur, hide)}</strong>
                    <span>
                      de {formatDisplayMoney(goal.targetCents, cur, hide)} · <strong>{prog.percent}%</strong>
                    </span>
                  </div>

                  <PoreMeter
                    done={goal.currentCents}
                    total={Math.max(1, goal.targetCents)}
                    label={`${prog.percent}% da meta ${goal.name}`}
                  />

                  {!readOnly && (
                    <div className="fin-goal-actions">
                      <button
                        type="button"
                        className="fin-goal-chip"
                        onClick={() => onContributeGoal(goal.id, 50_00, { date: todayIso, note: 'Aporte rápido' })}
                      >
                        +50
                      </button>
                      <button
                        type="button"
                        className="fin-goal-chip"
                        onClick={() => onContributeGoal(goal.id, 100_00, { date: todayIso, note: 'Aporte rápido' })}
                      >
                        +100
                      </button>
                      <button
                        type="button"
                        className="fin-goal-chip"
                        onClick={() => onContributeGoal(goal.id, 500_00, { date: todayIso, note: 'Aporte rápido' })}
                      >
                        +500
                      </button>
                      <button
                        type="button"
                        className="fin-goal-chip fin-goal-chip--accent"
                        onClick={() => setContribGoal(goal)}
                      >
                        Aportar / Resgatar
                      </button>
                    </div>
                  )}

                  {history.length > 0 && (
                    <div className="fin-goal-history-wrap">
                      <button
                        type="button"
                        className="fin-link-btn"
                        onClick={() => setExpandedHistoryId(showHistory ? null : goal.id)}
                      >
                        {showHistory ? 'Ocultar histórico' : `Histórico (${history.length})`}
                      </button>
                      {showHistory && (
                        <ul className="fin-goal-history-list">
                          {history.slice(0, 10).map((entry) => (
                            <li key={entry.id} className="fin-goal-history-row">
                              <span>
                                <strong>{formatShortDateLabelPt(entry.date, todayIso)}</strong>
                                {entry.note ? ` · ${entry.note}` : ''}
                                {entry.accountId && accMap.get(entry.accountId)
                                  ? ` (${accMap.get(entry.accountId)})`
                                  : ''}
                              </span>
                              <span className="fin-goal-history-right">
                                <strong className={entry.deltaCents >= 0 ? 'fin-pos-text' : 'is-neg'}>
                                  {entry.deltaCents >= 0 && !hide ? '+' : ''}
                                  {formatDisplayMoney(entry.deltaCents, cur, hide)}
                                </strong>
                                {!readOnly && (
                                  <button
                                    type="button"
                                    className="fin-row-action-btn"
                                    aria-label="Desfazer movimentação"
                                    title="Remover e reverter saldo"
                                    onClick={() => onDeleteGoalEntry(goal.id, entry.id)}
                                  >
                                    <TrashIcon size={12} />
                                  </button>
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ModalPresence value={goalDraft}>
        {(draft) => (
          <FinanceGoalModal
            draft={draft}
            currency={cur}
            onSave={(goal) => {
              // Preserve existing history when editing goal metadata
              const existing = goals.find((g) => g.id === goal.id);
              onSaveGoal(existing?.history ? { ...goal, history: existing.history } : goal);
              setGoalDraft(null);
            }}
            onDelete={(id) => {
              onDeleteGoal(id);
              setGoalDraft(null);
            }}
            onClose={() => setGoalDraft(null)}
          />
        )}
      </ModalPresence>

      <ModalPresence value={contribGoal}>
        {(goal) => (
          <GoalContributionModal
            goal={goal}
            accounts={accounts}
            currency={cur}
            todayIso={todayIso}
            onSubmit={(delta, opts) => {
              onContributeGoal(goal.id, delta, opts);
              setContribGoal(null);
            }}
            onClose={() => setContribGoal(null)}
          />
        )}
      </ModalPresence>
    </div>
  );
}
