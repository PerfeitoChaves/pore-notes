import { useMemo, useState } from 'react';
import {
  FINANCE_CURRENCIES,
  formatMoney,
  getCategoryMeta,
  type CategoryBreakdown,
  type CurrencyCode,
  type MonthlyTrendPoint,
} from '../../lib/finances';
import type {
  DailyCashflowOverview,
  YearlyProjectionPoint,
} from '../../lib/financesAnalytics';

export function formatDisplayMoney(
  cents: number,
  currency: CurrencyCode,
  hideValues?: boolean,
): string {
  if (hideValues) {
    const sym = FINANCE_CURRENCIES.find((c) => c.code === currency)?.symbol ?? 'R$';
    return `${sym}\u00a0••••`;
  }
  return formatMoney(cents, currency);
}

export function formatCompactMoney(
  cents: number,
  currency: CurrencyCode,
  hideValues?: boolean,
): string {
  if (hideValues) return '•••';
  const meta = FINANCE_CURRENCIES.find((c) => c.code === currency) ?? FINANCE_CURRENCIES[0];
  const sign = cents < 0 ? '-' : '';
  const val = Math.abs(cents) / 100;
  if (val >= 1_000_000) {
    return `${sign}${meta.symbol}${(val / 1_000_000).toFixed(1).replace('.', meta.decimalSep)}M`;
  }
  if (val >= 1000) {
    const k = val / 1000;
    const str = k >= 10 ? Math.round(k).toString() : k.toFixed(1).replace('.', meta.decimalSep);
    return `${sign}${meta.symbol}${str}k`;
  }
  return `${sign}${meta.symbol}${Math.round(val)}`;
}

/* ───────────────────── Daily Cashflow Area Chart ───────────────────── */

export function DailyCashflowChart({
  overview,
  currency,
  hideValues,
  monthName,
}: {
  overview: DailyCashflowOverview;
  currency: CurrencyCode;
  hideValues?: boolean;
  monthName: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const { points, lowestPoint } = overview;

  const chart = useMemo(() => {
    const w = 640;
    const h = 196;
    const padL = 12;
    const padR = 12;
    const padT = 18;
    const padB = 26;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;

    const vals = points.map((p) => p.cumulativeBalanceCents);
    const minRaw = Math.min(0, ...vals);
    const maxRaw = Math.max(100, ...vals);
    const span = Math.max(100, maxRaw - minRaw);
    const yPad = span * 0.12;
    const minVal = minRaw - (minRaw < 0 ? yPad : 0);
    const maxVal = maxRaw + yPad;
    const totalSpan = Math.max(1, maxVal - minVal);

    const xAt = (i: number) =>
      points.length <= 1 ? padL + innerW / 2 : padL + (i / (points.length - 1)) * innerW;
    const yAt = (val: number) => padT + innerH - ((val - minVal) / totalSpan) * innerH;

    const linePts = points.map((p, i) => ({ x: xAt(i), y: yAt(p.cumulativeBalanceCents), p }));
    let lineD = '';
    for (let i = 0; i < linePts.length; i += 1) {
      const curr = linePts[i];
      if (i === 0) {
        lineD += `M ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
      } else {
        const prev = linePts[i - 1];
        const midX = ((prev.x + curr.x) / 2).toFixed(1);
        lineD += ` C ${midX} ${prev.y.toFixed(1)}, ${midX} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
      }
    }

    const baseY = yAt(Math.max(minVal, Math.min(maxVal, 0)));
    const areaD =
      linePts.length > 0
        ? `${lineD} L ${linePts[linePts.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${linePts[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
        : '';

    const todayIdx = points.findIndex((p) => p.isToday);
    const lowIdx = lowestPoint ? points.findIndex((p) => p.iso === lowestPoint.iso) : -1;

    return { w, h, padT, innerH, baseY, linePts, lineD, areaD, todayIdx, lowIdx, minVal, maxVal };
  }, [points, lowestPoint]);

  const activePt = hoverIdx !== null ? chart.linePts[hoverIdx] : null;
  const endsNegative = overview.endingBalanceCents < 0;
  const strokeColor = endsNegative ? 'var(--danger)' : 'var(--ok)';

  return (
    <div className="fin-svg-chart-wrap">
      {activePt ? (
        <div className="fin-chart-readout">
          <strong>
            Dia {activePt.p.day} de {monthName}:{' '}
            <span className={activePt.p.cumulativeBalanceCents < 0 ? 'is-neg' : 'fin-pos-text'}>
              {formatDisplayMoney(activePt.p.cumulativeBalanceCents, currency, hideValues)}
            </span>
          </strong>
          <span className="fin-chart-readout-sub">
            {activePt.p.incomeCents > 0 && (
              <span className="fin-pos-text">
                +{formatDisplayMoney(activePt.p.incomeCents, currency, hideValues)}
              </span>
            )}
            {activePt.p.incomeCents > 0 && activePt.p.expenseCents > 0 ? ' · ' : ''}
            {activePt.p.expenseCents > 0 && (
              <span>−{formatDisplayMoney(activePt.p.expenseCents, currency, hideValues)}</span>
            )}
            {activePt.p.incomeCents === 0 && activePt.p.expenseCents === 0 && 'Sem movimentação'}
          </span>
        </div>
      ) : (
        <div className="fin-chart-readout">
          <span className="fin-chart-readout-sub">
            {overview.usesAccountsBase
              ? `Início: ${formatDisplayMoney(overview.startingBalanceCents, currency, hideValues)} · Final previsto: `
              : 'Saldo acumulado no mês: '}
            <strong className={overview.endingBalanceCents < 0 ? 'is-neg' : 'fin-pos-text'}>
              {formatDisplayMoney(overview.endingBalanceCents, currency, hideValues)}
            </strong>
          </span>
          {lowestPoint && lowestPoint.cumulativeBalanceCents < 0 && (
            <span className="fin-row-tag fin-row-tag--overdue">
              Menor: dia {lowestPoint.day} ({formatCompactMoney(lowestPoint.cumulativeBalanceCents, currency, hideValues)})
            </span>
          )}
        </div>
      )}

      <svg
        viewBox={`0 0 ${chart.w} ${chart.h}`}
        className="fin-svg-chart"
        role="img"
        aria-label={`Fluxo de caixa diário de ${monthName}`}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="finCashAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.14" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Zero reference line */}
        <line
          x1="12"
          x2={chart.w - 12}
          y1={chart.baseY}
          y2={chart.baseY}
          stroke="var(--border-strong)"
          strokeDasharray="4 4"
          strokeWidth="1"
        />

        {/* Today vertical marker */}
        {chart.todayIdx >= 0 && chart.linePts[chart.todayIdx] && (
          <g>
            <line
              x1={chart.linePts[chart.todayIdx].x}
              x2={chart.linePts[chart.todayIdx].x}
              y1={chart.padT}
              y2={chart.padT + chart.innerH}
              stroke="var(--accent-solid)"
              strokeDasharray="3 3"
              strokeWidth="1"
              opacity="0.45"
            />
            <text
              x={chart.linePts[chart.todayIdx].x}
              y={11}
              textAnchor="middle"
              fontSize="10"
              fontWeight="600"
              fill="var(--ink-secondary)"
            >
              Hoje
            </text>
          </g>
        )}

        {/* Area & Curve */}
        <path d={chart.areaD} fill="url(#finCashAreaGrad)" />
        <path
          d={chart.lineD}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Lowest negative point warning marker */}
        {chart.lowIdx >= 0 &&
          lowestPoint &&
          lowestPoint.cumulativeBalanceCents < 0 &&
          chart.linePts[chart.lowIdx] && (
            <circle
              cx={chart.linePts[chart.lowIdx].x}
              cy={chart.linePts[chart.lowIdx].y}
              r="4.5"
              fill="var(--danger)"
              stroke="var(--bg-canvas)"
              strokeWidth="2"
            />
          )}

        {/* Active hover dot */}
        {activePt && (
          <g>
            <line
              x1={activePt.x}
              x2={activePt.x}
              y1={chart.padT}
              y2={chart.padT + chart.innerH}
              stroke="var(--ink-muted)"
              strokeWidth="1"
              opacity="0.35"
            />
            <circle
              cx={activePt.x}
              cy={activePt.y}
              r="5"
              fill={activePt.p.cumulativeBalanceCents < 0 ? 'var(--danger)' : strokeColor}
              stroke="var(--bg-canvas)"
              strokeWidth="2"
            />
          </g>
        )}

        {/* Day axis labels */}
        {chart.linePts.map((pt, idx) => {
          const isLabelDay =
            pt.p.day === 1 ||
            pt.p.day === 8 ||
            pt.p.day === 15 ||
            pt.p.day === 22 ||
            idx === chart.linePts.length - 1;
          if (!isLabelDay) return null;
          return (
            <text
              key={pt.p.iso}
              x={pt.x}
              y={chart.h - 6}
              textAnchor={idx === 0 ? 'start' : idx === chart.linePts.length - 1 ? 'end' : 'middle'}
              fontSize="10.5"
              fill="var(--ink-muted)"
            >
              {pt.p.day}
            </text>
          );
        })}

        {/* Invisible hover hit bands */}
        {chart.linePts.map((pt, idx) => {
          const bandW = chart.w / Math.max(1, chart.linePts.length);
          return (
            <rect
              key={`hit-${pt.p.iso}`}
              x={pt.x - bandW / 2}
              y={0}
              width={bandW}
              height={chart.h}
              fill="transparent"
              style={{ cursor: 'crosshair' }}
              onMouseEnter={() => setHoverIdx(idx)}
            />
          );
        })}
      </svg>
    </div>
  );
}

/* ───────────────────── 6-Month Cashflow Bars Chart ───────────────────── */

export function CashflowBarsChart({
  trend,
  currency,
  budgetCents,
  hideValues,
  onSelectMonth,
}: {
  trend: readonly MonthlyTrendPoint[];
  currency: CurrencyCode;
  budgetCents: number;
  hideValues?: boolean;
  onSelectMonth: (year: number, monthIndex0: number) => void;
}) {
  const hasAnyIncome = trend.some((pt) => pt.incomeCents > 0);
  const maxCents = Math.max(
    100,
    budgetCents,
    ...trend.map((pt) => Math.max(pt.totalCents, pt.incomeCents)),
  );

  return (
    <div className="fin-trend-chart">
      {budgetCents > 0 && (
        <div
          className="fin-trend-budget-line"
          style={{
            bottom: `${Math.min(
              92,
              Math.max(14, Math.round((budgetCents / maxCents) * 100) * 0.72 + 18),
            )}%`,
          }}
        >
          <span className="fin-trend-budget-tag">
            Meta {formatCompactMoney(budgetCents, currency, hideValues)}
          </span>
        </div>
      )}

      {trend.map((pt) => {
        const heightPct =
          pt.totalCents > 0 ? Math.max(8, Math.round((pt.totalCents / maxCents) * 100)) : 0;
        const incomeHeightPct =
          pt.incomeCents > 0 ? Math.max(8, Math.round((pt.incomeCents / maxCents) * 100)) : 0;
        const paidRatio = pt.totalCents > 0 ? (pt.paidCents / pt.totalCents) * 100 : 0;
        const topLabel = hasAnyIncome
          ? pt.incomeCents > 0 || pt.totalCents > 0
            ? `${pt.netCents >= 0 ? '+' : '-'}${formatCompactMoney(Math.abs(pt.netCents), currency, hideValues)}`
            : '—'
          : pt.totalCents > 0
            ? formatCompactMoney(pt.totalCents, currency, hideValues)
            : '—';
        const tooltip = hideValues
          ? pt.fullLabel
          : hasAnyIncome
            ? `${pt.fullLabel}: Entradas +${formatMoney(pt.incomeCents, currency)} · Saídas ${formatMoney(pt.totalCents, currency)} · Saldo ${formatMoney(pt.netCents, currency)}`
            : `${pt.fullLabel}: ${formatMoney(pt.totalCents, currency)} (${pt.count} itens)`;

        return (
          <button
            key={pt.key}
            type="button"
            className={`fin-trend-col${pt.isSelected ? ' is-selected' : ''}`}
            title={tooltip}
            onClick={() => onSelectMonth(pt.year, pt.monthIndex0)}
          >
            <span
              className={`fin-trend-val${
                hasAnyIncome && (pt.incomeCents > 0 || pt.totalCents > 0)
                  ? pt.netCents >= 0
                    ? ' fin-pos-text'
                    : ' is-neg'
                  : ''
              }`}
            >
              {topLabel}
            </span>
            {hasAnyIncome ? (
              <span className="fin-trend-pair">
                <span className="fin-trend-bar-track fin-trend-bar-track--slim">
                  {incomeHeightPct > 0 && (
                    <span
                      className="fin-trend-bar-income"
                      style={{ height: `${incomeHeightPct}%` }}
                    />
                  )}
                </span>
                <span className="fin-trend-bar-track fin-trend-bar-track--slim">
                  {heightPct > 0 && (
                    <span className="fin-trend-bar-stack" style={{ height: `${heightPct}%` }}>
                      {paidRatio < 100 && (
                        <span
                          className="fin-trend-bar-rem"
                          style={{ height: `${100 - paidRatio}%` }}
                        />
                      )}
                      {paidRatio > 0 && (
                        <span
                          className="fin-trend-bar-paid"
                          style={{ height: `${paidRatio}%` }}
                        />
                      )}
                    </span>
                  )}
                </span>
              </span>
            ) : (
              <span className="fin-trend-bar-track">
                {heightPct > 0 && (
                  <span className="fin-trend-bar-stack" style={{ height: `${heightPct}%` }}>
                    {paidRatio < 100 && (
                      <span
                        className="fin-trend-bar-rem"
                        style={{ height: `${100 - paidRatio}%` }}
                      />
                    )}
                    {paidRatio > 0 && (
                      <span
                        className="fin-trend-bar-paid"
                        style={{ height: `${paidRatio}%` }}
                      />
                    )}
                  </span>
                )}
              </span>
            )}
            <span className="fin-trend-month">{pt.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ───────────────────── Category Donut Chart ───────────────────── */

export function CategoryDonutChart({
  byCategory,
  totalCents,
  currency,
  hideValues,
  onSelectCategory,
}: {
  byCategory: readonly CategoryBreakdown[];
  totalCents: number;
  currency: CurrencyCode;
  hideValues?: boolean;
  onSelectCategory: (category: CategoryBreakdown['category']) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const radius = 58;
  const stroke = 18;
  const circ = 2 * Math.PI * radius;

  let offset = 0;
  const slices = byCategory.slice(0, 7).map((entry) => {
    const meta = getCategoryMeta(entry.category);
    const len = entry.share * circ;
    const dashArray = `${Math.max(2, len - 2)} ${circ}`;
    const dashOffset = -offset;
    offset += len;
    return { entry, meta, dashArray, dashOffset };
  });

  const activeSlice = slices.find((s) => s.entry.category === hovered);

  return (
    <div className="fin-donut-layout">
      <div className="fin-donut-wrap">
        <svg viewBox="0 0 156 156" className="fin-donut-svg" role="img" aria-label="Distribuição por categoria">
          <circle
            cx="78"
            cy="78"
            r={radius}
            fill="none"
            stroke="var(--bg-hover)"
            strokeWidth={stroke}
          />
          {slices.map((s) => (
            <circle
              key={s.entry.category}
              cx="78"
              cy="78"
              r={radius}
              fill="none"
              stroke={s.meta.color}
              strokeWidth={hovered === s.entry.category ? stroke + 4 : stroke}
              strokeDasharray={s.dashArray}
              strokeDashoffset={s.dashOffset}
              transform="rotate(-90 78 78)"
              style={{
                cursor: 'pointer',
                transition: 'stroke-width 150ms ease, opacity 150ms ease',
                opacity: hovered && hovered !== s.entry.category ? 0.45 : 1,
              }}
              onMouseEnter={() => setHovered(s.entry.category)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelectCategory(s.entry.category)}
            />
          ))}
        </svg>
        <div className="fin-donut-center">
          <span className="fin-donut-center-label">
            {activeSlice ? activeSlice.meta.label : 'Total saídas'}
          </span>
          <strong className="fin-donut-center-val">
            {formatCompactMoney(
              activeSlice ? activeSlice.entry.amountCents : totalCents,
              currency,
              hideValues,
            )}
          </strong>
          {activeSlice && (
            <span className="fin-donut-center-pct">
              {Math.round(activeSlice.entry.share * 100)}%
            </span>
          )}
        </div>
      </div>

      <div className="fin-donut-legend">
        {slices.map((s) => {
          const pct = Math.round(s.entry.share * 100);
          return (
            <button
              key={s.entry.category}
              type="button"
              className={`fin-donut-row${hovered === s.entry.category ? ' is-hovered' : ''}`}
              onMouseEnter={() => setHovered(s.entry.category)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelectCategory(s.entry.category)}
            >
              <span className="fin-donut-row-left">
                <span className="fin-cat-dot" style={{ background: s.meta.color }} />
                <span>{s.meta.label}</span>
              </span>
              <span className="fin-donut-row-right">
                <strong>{formatDisplayMoney(s.entry.amountCents, currency, hideValues)}</strong>
                <span className="fin-cat-bar-pct">{pct}%</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ───────────────────── 12-Month Projection SVG Chart ───────────────────── */

export function YearlyProjectionChart({
  points,
  currency,
  hideValues,
}: {
  points: readonly YearlyProjectionPoint[];
  currency: CurrencyCode;
  hideValues?: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 720;
  const h = 216;
  const padL = 16;
  const padR = 16;
  const padT = 22;
  const padB = 28;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const maxBar = Math.max(100, ...points.map((p) => Math.max(p.incomeCents, p.expenseCents)));
  const minNW = Math.min(0, ...points.map((p) => p.cumulativeNetWorthCents));
  const maxNW = Math.max(maxBar, ...points.map((p) => p.cumulativeNetWorthCents));
  const nwSpan = Math.max(100, maxNW - minNW);

  const slotW = innerW / Math.max(1, points.length);
  const barW = Math.max(6, Math.min(18, slotW * 0.28));

  const linePts = points.map((p, i) => ({
    x: padL + i * slotW + slotW / 2,
    y: padT + innerH - ((p.cumulativeNetWorthCents - minNW) / nwSpan) * innerH,
    p,
  }));
  const lineD = linePts
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const active = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="fin-svg-chart-wrap">
      <div className="fin-chart-readout">
        {active ? (
          <>
            <strong>{active.fullLabel}</strong>
            <span className="fin-chart-readout-sub">
              <span className="fin-pos-text">+{formatCompactMoney(active.incomeCents, currency, hideValues)}</span>
              {' · '}
              <span>−{formatCompactMoney(active.expenseCents, currency, hideValues)}</span>
              {' · Patrimônio '}
              <strong>{formatCompactMoney(active.cumulativeNetWorthCents, currency, hideValues)}</strong>
              {active.reliefCents > 0
                ? ` · Alívio ${formatCompactMoney(active.reliefCents, currency, hideValues)}`
                : ''}
            </span>
          </>
        ) : (
          <span className="fin-chart-readout-sub">
            Barras verdes (entradas), barras escuras (saídas) e linha azul (evolução patrimonial estimada).
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="fin-svg-chart"
        role="img"
        aria-label="Projeção financeira de 12 meses"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <line
          x1={padL}
          x2={w - padR}
          y1={padT + innerH}
          y2={padT + innerH}
          stroke="var(--border-hairline)"
          strokeWidth="1"
        />

        {points.map((p, i) => {
          const cx = padL + i * slotW + slotW / 2;
          const incH = p.incomeCents > 0 ? Math.max(3, (p.incomeCents / maxBar) * innerH * 0.78) : 0;
          const expH = p.expenseCents > 0 ? Math.max(3, (p.expenseCents / maxBar) * innerH * 0.78) : 0;
          return (
            <g
              key={p.key}
              onMouseEnter={() => setHoverIdx(i)}
              style={{ cursor: 'pointer' }}
            >
              <rect
                x={padL + i * slotW}
                y={0}
                width={slotW}
                height={h}
                fill={hoverIdx === i ? 'var(--bg-hover)' : 'transparent'}
                rx="6"
              />
              {incH > 0 && (
                <rect
                  x={cx - barW - 1.5}
                  y={padT + innerH - incH}
                  width={barW}
                  height={incH}
                  rx="3"
                  fill="var(--ok)"
                  opacity="0.72"
                />
              )}
              {expH > 0 && (
                <rect
                  x={cx + 1.5}
                  y={padT + innerH - expH}
                  width={barW}
                  height={expH}
                  rx="3"
                  fill="var(--ink-primary)"
                  opacity="0.72"
                />
              )}
              {p.reliefCents > 0 && (
                <circle cx={cx} cy={padT - 8} r="3.5" fill="var(--ok)" />
              )}
              <text
                x={cx}
                y={h - 8}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight={i === 0 ? '700' : '500'}
                fill="var(--ink-muted)"
              >
                {p.shortLabel}
              </text>
            </g>
          );
        })}

        <path
          d={lineD}
          fill="none"
          stroke="var(--icon-accent)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ pointerEvents: 'none' }}
        />
        {linePts.map((pt, i) => (
          <circle
            key={`nw-${pt.p.key}`}
            cx={pt.x}
            cy={pt.y}
            r={hoverIdx === i ? '4.5' : '2.8'}
            fill="var(--icon-accent)"
            stroke="var(--bg-canvas)"
            strokeWidth="1.5"
            style={{ pointerEvents: 'none' }}
          />
        ))}
      </svg>
    </div>
  );
}

/* ───────────────────── Goal Progress Ring ───────────────────── */

export function GoalProgressRing({
  percent,
  color,
  icon,
  size = 56,
}: {
  percent: number;
  color: string;
  icon: string;
  size?: number;
}) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, percent));
  const dash = (clamped / 100) * c;

  return (
    <div className="fin-goal-ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 56 56" width={size} height={size} aria-hidden="true">
        <circle cx="28" cy="28" r={r} fill="none" stroke="var(--bg-hover)" strokeWidth="5" />
        <circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c}`}
          transform="rotate(-90 28 28)"
          style={{ transition: 'stroke-dasharray 380ms var(--ease-out-expo)' }}
        />
      </svg>
      <span className="fin-goal-ring-icon">{icon}</span>
    </div>
  );
}
