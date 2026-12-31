import { useMemo, useState } from 'react';
import type { EventCategoryId, EventCategorySummary, EventMonthlyCashflow, EventTableShape } from '../../lib/events';
import type { EventReadinessResult, PayerBreakdownRow } from '../../lib/eventsAnalytics';
import { formatMoney, type CurrencyCode } from '../../lib/finances';

function compactMoney(cents: number, currency: CurrencyCode): string {
  const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : 'R$';
  const val = Math.abs(cents) / 100;
  const sign = cents < 0 ? '-' : '';
  if (val >= 1_000_000) return `${sign}${sym}${(val / 1_000_000).toFixed(1).replace('.', ',')}M`;
  if (val >= 1_000) return `${sign}${sym}${val >= 10_000 ? Math.round(val / 1000) : (val / 1000).toFixed(1).replace('.', ',')}k`;
  return `${sign}${sym}${Math.round(val)}`;
}

/* ───────────────────── Readiness Radial Ring ────────────────────── */

export function ReadinessRingChart({ readiness }: { readiness: EventReadinessResult }) {
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.max(0, Math.min(100, readiness.score)) / 100) * circumference;

  const pillarList = [
    readiness.pillars.vendors,
    readiness.pillars.milestones,
    readiness.pillars.finances,
    readiness.pillars.guests,
  ];

  return (
    <div className="ev-readiness-box">
      <div className="ev-ring-wrap">
        <svg viewBox="0 0 96 96" className="ev-ring-svg" role="img" aria-label={`Prontidão do evento: ${readiness.score}%`}>
          <circle cx="48" cy="48" r={radius} className="ev-ring-track" />
          <circle
            cx="48"
            cy="48"
            r={radius}
            className="ev-ring-value"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            transform="rotate(-90 48 48)"
          />
        </svg>
        <div className="ev-ring-center">
          <strong>{readiness.score}%</strong>
          <span>{readiness.label}</span>
        </div>
      </div>
      <div className="ev-pillar-bars">
        {pillarList.map((p) => (
          <div key={p.label} className="ev-pillar-row">
            <div className="ev-pillar-top">
              <span className="ev-pillar-label">{p.label}</span>
              <span className="ev-pillar-detail">{p.detail}</span>
            </div>
            <div className="ev-progress ev-progress--xs">
              <div className="ev-progress-fill" style={{ width: `${p.score}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─────────────────── Budget Category Donut Chart ────────────────── */

export function EventBudgetDonutChart({
  categories,
  currency,
  totalBudgetCents,
  onSelectCategory,
}: {
  categories: readonly EventCategorySummary[];
  currency: CurrencyCode;
  totalBudgetCents: number;
  onSelectCategory?: (category: EventCategoryId) => void;
}) {
  const [hovered, setHovered] = useState<EventCategoryId | null>(null);

  const slices = useMemo(() => {
    const active = categories
      .map((c) => ({ ...c, metric: c.contractedCents > 0 ? c.contractedCents : c.plannedCents }))
      .filter((c) => c.metric > 0)
      .sort((a, b) => b.metric - a.metric);
    const total = active.reduce((s, c) => s + c.metric, 0);
    const contractedTotal = active.reduce((s, c) => s + c.contractedCents, 0);
    const radius = 58;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    const items = active.map((c) => {
      const share = total > 0 ? c.metric / total : 0;
      const len = share * circumference;
      const item = { ...c, sharePct: Math.round(share * 100), len, dashOffset: -offset };
      offset += len;
      return item;
    });
    return { items, total, contractedTotal, radius, circumference };
  }, [categories]);

  const activeSlice = hovered ? slices.items.find((s) => s.category === hovered) : null;
  const centerValue = activeSlice
    ? compactMoney(activeSlice.contractedCents > 0 ? activeSlice.contractedCents : activeSlice.metric, currency)
    : compactMoney(slices.contractedTotal > 0 ? slices.contractedTotal : slices.total, currency);
  const centerSub = activeSlice
    ? `${activeSlice.shortLabel} (${activeSlice.sharePct}%)`
    : slices.contractedTotal > 0 && totalBudgetCents > 0
      ? `${Math.round((slices.contractedTotal / totalBudgetCents) * 100)}% do teto`
      : slices.contractedTotal > 0
        ? 'Contratado'
        : 'Planejado';

  if (slices.items.length === 0) {
    return (
      <div className="ev-empty">
        <strong>Sem distribuição de orçamento ainda.</strong>
        <span>Defina tetos por categoria ou cadastre fornecedores para ver o gráfico.</span>
      </div>
    );
  }

  return (
    <div className="ev-donut-layout">
      <div className="ev-donut-wrap">
        <svg viewBox="0 0 150 150" className="ev-donut-svg" role="img" aria-label="Distribuição do orçamento por categoria">
          <circle cx="75" cy="75" r={slices.radius} className="ev-donut-track" />
          {slices.items.map((s) => {
            const dim = hovered && hovered !== s.category;
            return (
              <circle
                key={s.category}
                cx="75"
                cy="75"
                r={slices.radius}
                fill="none"
                stroke={s.color}
                strokeWidth={hovered === s.category ? 20 : 16}
                strokeDasharray={`${Math.max(1, s.len - 2)} ${slices.circumference}`}
                strokeDashoffset={s.dashOffset}
                transform="rotate(-90 75 75)"
                opacity={dim ? 0.35 : 1}
                style={{ cursor: onSelectCategory ? 'pointer' : 'default', transition: 'opacity 160ms ease, stroke-width 160ms ease' }}
                onMouseEnter={() => setHovered(s.category)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelectCategory?.(s.category)}
              />
            );
          })}
        </svg>
        <div className="ev-donut-center">
          <strong>{centerValue}</strong>
          <span>{centerSub}</span>
        </div>
      </div>

      <div className="ev-donut-legend">
        {slices.items.slice(0, 7).map((s) => (
          <button
            key={s.category}
            type="button"
            className={`ev-legend-row${hovered === s.category ? ' is-active' : ''}`}
            onMouseEnter={() => setHovered(s.category)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => onSelectCategory?.(s.category)}
          >
            <span className="ev-cat-dot" style={{ background: s.color }} />
            <span className="ev-legend-name">{s.shortLabel}</span>
            <span className="ev-legend-pct">{s.sharePct}%</span>
            <span className="ev-legend-val">
              {compactMoney(s.contractedCents > 0 ? s.contractedCents : s.metric, currency)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ────────────────── Monthly Cashflow Stacked Bars ───────────────── */

export function EventCashflowBarChart({
  cashflow,
  currency,
}: {
  cashflow: readonly EventMonthlyCashflow[];
  currency: CurrencyCode;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const visible = cashflow.slice(0, 12);
  const maxTotal = Math.max(1, ...visible.map((m) => m.totalCents));
  const active = hoverIdx !== null ? visible[hoverIdx] : null;

  if (visible.length === 0) {
    return (
      <div className="ev-empty">
        <strong>Sem parcelas agendadas.</strong>
        <span>Gere parcelas nos fornecedores para acompanhar o desembolso mensal aqui.</span>
      </div>
    );
  }

  return (
    <div className="ev-bars-wrap">
      <div className="ev-bars-readout">
        {active ? (
          <>
            <strong>{active.label}</strong>
            <span>
              Pago <b style={{ color: 'var(--ev-ok)' }}>{formatMoney(active.paidCents, currency)}</b> ·{' '}
              A vencer <b>{formatMoney(Math.max(0, active.pendingCents - active.overdueCents), currency)}</b>
              {active.overdueCents > 0 && (
                <> · Vencido <b style={{ color: 'var(--ev-danger)' }}>{formatMoney(active.overdueCents, currency)}</b></>
              )}
            </span>
          </>
        ) : (
          <>
            <strong>Desembolso mensal</strong>
            <span>Passe o mouse ou toque em um mês para detalhar</span>
          </>
        )}
      </div>

      <div className="ev-bars-grid" role="group" aria-label="Gráfico de barras do fluxo mensal de pagamentos">
        {visible.map((m, i) => {
          const paidH = Math.round((m.paidCents / maxTotal) * 100);
          const futureCents = Math.max(0, m.pendingCents - m.overdueCents);
          const futureH = Math.round((futureCents / maxTotal) * 100);
          const overdueH = Math.round((m.overdueCents / maxTotal) * 100);
          const shortMonth = `${m.label.slice(0, 3)}/${m.monthKey.slice(2, 4)}`;
          return (
            <button
              key={m.monthKey}
              type="button"
              className={`ev-bar-col${hoverIdx === i ? ' is-active' : ''}`}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              onFocus={() => setHoverIdx(i)}
              onClick={() => setHoverIdx(i)}
              aria-label={`${m.label}: total ${formatMoney(m.totalCents, currency)}`}
            >
              <span className="ev-bar-top-val">{compactMoney(m.totalCents, currency)}</span>
              <span className="ev-bar-track">
                {overdueH > 0 && <span className="ev-bar-seg ev-bar-seg--danger" style={{ height: `${Math.max(4, overdueH)}%` }} />}
                {futureH > 0 && <span className="ev-bar-seg ev-bar-seg--pending" style={{ height: `${Math.max(4, futureH)}%` }} />}
                {paidH > 0 && <span className="ev-bar-seg ev-bar-seg--paid" style={{ height: `${Math.max(4, paidH)}%` }} />}
              </span>
              <span className="ev-bar-label">{shortMonth}</span>
            </button>
          );
        })}
      </div>

      <div className="ev-bars-legend">
        <span><i className="ev-dot-paid" /> Pago</span>
        <span><i className="ev-dot-pending" /> A vencer</span>
        <span><i className="ev-dot-danger" /> Vencido</span>
      </div>
    </div>
  );
}

/* ────────────────────── Payer Split Bar ─────────────────────────── */

const PAYER_COLORS = ['#8b5e3c', '#4d6f9e', '#6b8e6b', '#b56576', '#7a5fa1', '#4f7d7a'];

export function PayerSplitBar({
  rows,
  unassignedCents,
  currency,
}: {
  rows: readonly PayerBreakdownRow[];
  unassignedCents: number;
  currency: CurrencyCode;
}) {
  const total = rows.reduce((s, r) => s + r.totalCents, 0) + unassignedCents;
  if (total <= 0) return null;

  return (
    <div className="ev-payer-split">
      <div className="ev-payer-track" aria-label="Divisão de gastos por pagador">
        {rows.map((r, i) => {
          const w = (r.totalCents / total) * 100;
          if (w <= 0) return null;
          return (
            <span
              key={r.payer}
              className="ev-payer-seg"
              style={{ width: `${w}%`, background: PAYER_COLORS[i % PAYER_COLORS.length] }}
              title={`${r.payer}: ${formatMoney(r.totalCents, currency)} (${r.sharePct}%)`}
            />
          );
        })}
        {unassignedCents > 0 && (
          <span
            className="ev-payer-seg ev-payer-seg--unassigned"
            style={{ width: `${(unassignedCents / total) * 100}%` }}
            title={`Sem pagador: ${formatMoney(unassignedCents, currency)}`}
          />
        )}
      </div>

      <div className="ev-payer-legend">
        {rows.map((r, i) => (
          <div key={r.payer} className="ev-payer-chip">
            <span className="ev-cat-dot" style={{ background: PAYER_COLORS[i % PAYER_COLORS.length] }} />
            <strong>{r.payer}</strong>
            <span>{formatMoney(r.totalCents, currency)} ({r.sharePct}%)</span>
          </div>
        ))}
        {unassignedCents > 0 && (
          <div className="ev-payer-chip">
            <span className="ev-cat-dot" style={{ background: 'var(--border-strong)' }} />
            <strong>Sem pagador</strong>
            <span>{formatMoney(unassignedCents, currency)} ({Math.round((unassignedCents / total) * 100)}%)</span>
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────── Visual Seating Table SVG ─────────────────── */

export function SeatingTableVisual({
  shape = 'round',
  capacity,
  confirmedSeats,
  pendingSeats,
}: {
  shape?: EventTableShape;
  capacity: number;
  confirmedSeats: number;
  pendingSeats: number;
}) {
  const safeCap = Math.max(1, Math.min(24, capacity));
  const used = confirmedSeats + pendingSeats;
  const overbooked = used > capacity;
  const dotCount = Math.min(24, Math.max(safeCap, used));

  const seats = Array.from({ length: dotCount }, (_, i) => {
    const kind =
      i >= capacity
        ? 'over'
        : i < confirmedSeats
          ? 'confirmed'
          : i < confirmedSeats + pendingSeats
            ? 'pending'
            : 'empty';

    if (shape === 'round') {
      const angle = (i / dotCount) * Math.PI * 2 - Math.PI / 2;
      const x = 60 + Math.cos(angle) * 40;
      const y = 44 + Math.sin(angle) * 32;
      return { x, y, kind, i };
    }
    const topCount = Math.ceil(dotCount / 2);
    const isTop = i < topCount;
    const idx = isTop ? i : i - topCount;
    const rowTotal = isTop ? topCount : dotCount - topCount;
    const x = 18 + (rowTotal <= 1 ? 42 : (idx / (rowTotal - 1)) * 84);
    const y = isTop ? 16 : 72;
    return { x, y, kind, i };
  });

  return (
    <svg viewBox="0 0 120 88" className="ev-table-svg" aria-hidden="true">
      {shape === 'round' ? (
        <ellipse
          cx="60"
          cy="44"
          rx="27"
          ry="21"
          className={`ev-table-surface${overbooked ? ' is-over' : ''}`}
        />
      ) : (
        <rect
          x="14"
          y="28"
          width="92"
          height="32"
          rx={shape === 'imperial' ? 4 : 8}
          className={`ev-table-surface${overbooked ? ' is-over' : ''}`}
        />
      )}
      <text x="60" y="47" textAnchor="middle" className="ev-table-svg-label">
        {used}/{capacity}
      </text>
      {seats.map((s) => (
        <circle key={s.i} cx={s.x} cy={s.y} r="5" className={`ev-seat-dot ev-seat-dot--${s.kind}`} />
      ))}
    </svg>
  );
}
