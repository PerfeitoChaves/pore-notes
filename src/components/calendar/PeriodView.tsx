import { useMemo } from 'react';
import {
  addDays,
  addMonths,
  completionByDay,
  completionStreaks,
  formatLongDate,
  GOAL_PERIODS,
  MONTH_LONG,
  MONTH_SHORT,
  parseIso,
  periodLabel,
  startOfWeek,
  WEEKDAY_SHORT,
  type CalGoal,
  type CalOccurrence,
  type DayCompletion,
  type GoalPeriod,
} from '../../lib/calendar';
import { FlagIcon, PlusIcon } from '../Icons';

export interface GoalWithProgress {
  goal: CalGoal;
  value: number;
}

function level(c: DayCompletion | undefined): number {
  if (!c || c.total === 0) return -1;
  const r = c.done / c.total;
  if (r === 0) return 0;
  if (r < 0.34) return 1;
  if (r < 0.67) return 2;
  if (r < 1) return 3;
  return 4;
}

function pct(done: number, total: number): number {
  return total === 0 ? 0 : Math.round((done / total) * 100);
}

export function GoalRow({
  entry,
  readOnly,
  compact = false,
  onOpen,
  onBump,
  onMenu,
}: {
  entry: GoalWithProgress;
  readOnly: boolean;
  compact?: boolean;
  onOpen: (goal: CalGoal) => void;
  onBump: (goal: CalGoal, delta: number) => void;
  onMenu?: (e: React.MouseEvent, goal: CalGoal) => void;
}) {
  const { goal, value } = entry;
  const ratio = Math.min(1, value / goal.target);
  const done = value >= goal.target;
  return (
    <div
      className={`cal-goal-row${compact ? ' is-compact' : ''}${done ? ' is-done' : ''}`}
      style={{ '--cal-color': goal.color } as React.CSSProperties}
      onContextMenu={onMenu ? (e) => onMenu(e, goal) : undefined}
    >
      <button type="button" className="cal-goal-main" onClick={() => onOpen(goal)} title="Editar meta">
        <span className="cal-goal-title">{goal.title || 'Meta sem título'}</span>
        <span className="cal-goal-bar" aria-hidden="true">
          <span style={{ width: `${ratio * 100}%` }} />
        </span>
        <span className="cal-goal-meta">
          {Math.round(ratio * 100)}% · {Number.isInteger(value) ? value : value.toFixed(1)} de {goal.target}
          {goal.unit ? ` ${goal.unit}` : ''}
          {goal.track.kind !== 'manual' && <span className="cal-goal-auto"> · automático</span>}
        </span>
      </button>
      {goal.track.kind === 'manual' && !readOnly && (
        <span className="cal-goal-bump">
          <button type="button" onClick={() => onBump(goal, -1)} aria-label={`Diminuir ${goal.title}`} disabled={value <= 0}>
            −
          </button>
          <button type="button" onClick={() => onBump(goal, 1)} aria-label={`Aumentar ${goal.title}`}>
            +
          </button>
        </span>
      )}
    </div>
  );
}

export function PeriodView({
  kind,
  from,
  to,
  today,
  weekStartsOn,
  occurrences,
  goals,
  readOnly,
  onGoDay,
  onGoMonth,
  onOpenGoal,
  onNewGoal,
  onBumpGoal,
  onGoalMenu,
}: {
  kind: Exclude<GoalPeriod, 'week' | 'month'>;
  from: string;
  to: string;
  today: string;
  weekStartsOn: 0 | 1;
  occurrences: CalOccurrence[];
  /** Goals whose period lies inside [from, to], with their progress. */
  goals: GoalWithProgress[];
  readOnly: boolean;
  onGoDay: (date: string) => void;
  onGoMonth: (date: string) => void;
  onOpenGoal: (goal: CalGoal) => void;
  onNewGoal: (period: GoalPeriod) => void;
  onBumpGoal: (goal: CalGoal, delta: number) => void;
  onGoalMenu?: (e: React.MouseEvent, goal: CalGoal) => void;
}) {
  const byDay = useMemo(() => completionByDay(occurrences), [occurrences]);

  const stats = useMemo(() => {
    let total = 0;
    let done = 0;
    let fullDays = 0;
    let activeDays = 0;
    const last = to < today ? to : today;
    for (let d = from; d <= last; d = addDays(d, 1)) {
      const c = byDay.get(d);
      if (!c || c.total === 0) continue;
      activeDays += 1;
      total += c.total;
      done += c.done;
      if (c.done === c.total) fullDays += 1;
    }
    const streaks = completionStreaks(byDay, from, last);
    return { total, done, fullDays, activeDays, ...streaks, started: from <= today };
  }, [byDay, from, to, today]);

  // Columns = weeks; rows = weekdays (starting on the user's first day).
  const weeks = useMemo(() => {
    const out: string[][] = [];
    for (let w = startOfWeek(from, weekStartsOn); w <= to; w = addDays(w, 7)) {
      out.push(Array.from({ length: 7 }, (_, i) => addDays(w, i)));
    }
    return out;
  }, [from, to, weekStartsOn]);

  const months = useMemo(() => {
    const out: { start: string; label: string; done: number; total: number }[] = [];
    for (let m = from; m <= to; m = addMonths(m, 1)) {
      const end = addDays(addMonths(m, 1), -1);
      let done = 0;
      let total = 0;
      for (let d = m; d <= end && d <= today; d = addDays(d, 1)) {
        const c = byDay.get(d);
        if (c) {
          done += c.done;
          total += c.total;
        }
      }
      out.push({ start: m, label: MONTH_LONG[parseIso(m).getMonth()], done, total });
    }
    return out;
  }, [byDay, from, to, today]);

  const rowLabels = Array.from({ length: 7 }, (_, i) => WEEKDAY_SHORT[(i + weekStartsOn) % 7]);
  const own = goals.filter((g) => g.goal.period === kind);
  const smaller = goals.filter((g) => g.goal.period !== kind);
  const noun = GOAL_PERIODS.find((p) => p.value === kind)?.noun ?? '';

  return (
    <div className={`cal-period-view cal-period-view--${kind}`}>
      <section className="cal-pv-stats" aria-label="Resumo do período">
        <div className="cal-pv-stat">
          <span className="cal-pv-stat-label">Constância</span>
          <strong>{stats.started ? `${pct(stats.done, stats.total)}%` : '—'}</strong>
          <span className="cal-pv-stat-sub">
            {stats.total
              ? `${stats.done} de ${stats.total} ${stats.total === 1 ? 'item feito' : 'itens feitos'}`
              : 'nada para marcar ainda'}
          </span>
        </div>
        <div className="cal-pv-stat">
          <span className="cal-pv-stat-label">Dias completos</span>
          <strong>{stats.fullDays}</strong>
          <span className="cal-pv-stat-sub">
            de {stats.activeDays} {stats.activeDays === 1 ? 'dia' : 'dias'} com algo marcado
          </span>
        </div>
        <div className="cal-pv-stat">
          <span className="cal-pv-stat-label">Sequência atual</span>
          <strong>{stats.current}</strong>
          <span className="cal-pv-stat-sub">{stats.current === 1 ? 'dia' : 'dias'} com tudo feito</span>
        </div>
        <div className="cal-pv-stat">
          <span className="cal-pv-stat-label">Melhor sequência</span>
          <strong>{stats.best}</strong>
          <span className="cal-pv-stat-sub">{stats.best === 1 ? 'dia' : 'dias'} seguidos</span>
        </div>
      </section>

      <section className="cal-pv-card">
        <div className="cal-pv-card-head">
          <h3>Mapa de constância</h3>
          <span className="cal-pv-legend" aria-hidden="true">
            menos
            {[0, 1, 2, 3, 4].map((l) => (
              <span key={l} className={`cal-heat-cell cal-heat-l${l}`} />
            ))}
            mais
          </span>
        </div>
        <div className="cal-heat" style={{ '--cal-weeks': weeks.length } as React.CSSProperties}>
          <div className="cal-heat-months" aria-hidden="true">
            {weeks.map((w) => {
              const firstOfMonth = w.find((d) => d >= from && d <= to && parseIso(d).getDate() === 1);
              return (
                <span key={w[0]} className="cal-heat-month">
                  {firstOfMonth ? MONTH_SHORT[parseIso(firstOfMonth).getMonth()] : ''}
                </span>
              );
            })}
          </div>
          <div className="cal-heat-body">
            <div className="cal-heat-rows" aria-hidden="true">
              {rowLabels.map((l, i) => (
                <span key={l}>{i % 2 === 1 ? l : ''}</span>
              ))}
            </div>
            <div className="cal-heat-grid" role="grid" aria-label="Constância por dia">
              {weeks.map((w) => (
                <div key={w[0]} className="cal-heat-col" role="row">
                  {w.map((d) => {
                    const outside = d < from || d > to;
                    const c = byDay.get(d);
                    const lv = level(c);
                    const future = d > today;
                    const label = `${formatLongDate(d)}: ${c && c.total ? `${c.done} de ${c.total} feitos` : 'nada marcado'}`;
                    return outside ? (
                      <span key={d} className="cal-heat-cell is-outside" role="gridcell" />
                    ) : (
                      <button
                        key={d}
                        type="button"
                        role="gridcell"
                        className={`cal-heat-cell cal-heat-l${lv}${future ? ' is-future' : ''}${d === today ? ' is-today' : ''}`}
                        title={label}
                        aria-label={label}
                        onClick={() => onGoDay(d)}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
        {months.length > 1 && (
          <div className="cal-pv-months">
            {months.map((m) => {
              const p = pct(m.done, m.total);
              return (
                <button key={m.start} type="button" className="cal-pv-month" onClick={() => onGoMonth(m.start)} title={`Abrir ${m.label}`}>
                  <span className="cal-pv-month-name">{m.label}</span>
                  <span className="cal-goal-bar" aria-hidden="true">
                    <span style={{ width: `${p}%` }} />
                  </span>
                  <span className="cal-pv-month-pct">{m.total ? `${p}%` : '—'}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="cal-pv-card">
        <div className="cal-pv-card-head">
          <h3>
            <FlagIcon size={14} /> Metas {noun}
          </h3>
          {!readOnly && (
            <button type="button" className="cal-btn" onClick={() => onNewGoal(kind)}>
              <PlusIcon size={13} /> Nova meta
            </button>
          )}
        </div>
        {own.length === 0 ? (
          <p className="cal-pv-empty">
            Nenhuma meta para {periodLabel(kind, from)}.{' '}
            {!readOnly && 'Crie uma e acompanhe o progresso aqui — ela pode contar sozinha o que você marca como feito.'}
          </p>
        ) : (
          <div className="cal-goal-list">
            {own.map((g) => (
              <GoalRow key={g.goal.id} entry={g} readOnly={readOnly} onOpen={onOpenGoal} onBump={onBumpGoal} onMenu={onGoalMenu} />
            ))}
          </div>
        )}
        {smaller.length > 0 && (
          <>
            <h4 className="cal-pv-subhead">Outras metas dentro deste período</h4>
            <div className="cal-goal-list">
              {smaller.map((g) => (
                <GoalRow key={g.goal.id} entry={g} readOnly={readOnly} onOpen={onOpenGoal} onBump={onBumpGoal} onMenu={onGoalMenu} />
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
