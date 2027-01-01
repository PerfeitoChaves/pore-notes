import { useCallback, useMemo, useRef, useState } from 'react';
import { useTapOutside } from '../../hooks/useTapOutside';
import { guestField, type BudgetBar, type MoneyLine } from '../../lib/eventCharts';
import { formatEventShortDatePt, type EventGuest, type EventTableShape } from '../../lib/events';
import type { PayerBreakdownRow } from '../../lib/eventsAnalytics';
import { formatMoney, type CurrencyCode } from '../../lib/finances';
import { plural } from '../../lib/plural';
import { FlowLine } from '../FlowLine';
import { CloseIcon } from '../Icons';

/* ───────────────────── The money until the event ────────────────── */

/** What went out so far and what is still to go out until the event, as one line that goes up. */
export function EventMoneyFlow({
  line,
  contractedCents,
  currency,
  active,
  onActive,
}: {
  line: MoneyLine;
  contractedCents: number;
  currency: CurrencyCode;
  active: number | null;
  onActive: (index: number | null) => void;
}) {
  const money = (cents: number) => formatMoney(cents, currency);
  const { points, today } = line;
  const at = active !== null ? points[active] : undefined;
  // It only helps when there is more contracted than there are instalments for.
  const unplanned = contractedCents - line.endCents;

  return (
    <div className="ev-flow">
      <div className="ev-flow-said" aria-live="off">
        {at ? (
          <>
            <span>
              {at.from === at.to ? formatEventShortDatePt(at.to) : `${formatEventShortDatePt(at.from)} a ${formatEventShortDatePt(at.to)}`}:{' '}
              <strong>{money(at.totalCents)}</strong>
            </span>
            <span>
              {at.payments.length === 0
                ? 'Sem parcelas'
                : `${at.payments.slice(0, 2).map((p) => `${p.name} (${money(p.amountCents)})`).join(', ')}${at.payments.length > 2 ? ` e mais ${at.payments.length - 2}` : ''}`}
            </span>
          </>
        ) : (
          <>
            <span>
              Pago até hoje: <strong>{money(line.paidCents)}</strong>
            </span>
            {line.endCents > line.paidCents && <span>Com tudo pago: <strong>{money(line.endCents)}</strong></span>}
            {line.lateCents > 0 && <span className="ev-tag ev-tag--danger">{money(line.lateCents)} vencidos</span>}
          </>
        )}
      </div>
      <FlowLine
        label={`Pagamentos ao longo do tempo: ${money(line.paidCents)} pagos de ${money(line.endCents)}`}
        points={points.map((p) => ({ key: p.to, at: p.at, value: p.totalCents }))}
        tone="accent"
        level={unplanned > 0 ? { value: contractedCents, label: `Contratado: ${money(contractedCents)}` } : undefined}
        today={today}
        dottedAhead
        marks={line.lateCents > 0 && today >= 0 ? [{ index: today + 1, tone: 'danger' }] : []}
        ticks={line.months}
        active={active}
        onActive={onActive}
      />
      {unplanned > 0 && (
        <p className="ev-more-line">{money(unplanned)} do que foi contratado ainda não têm parcela marcada.</p>
      )}
    </div>
  );
}

/* ─────────────────────── Money by category ──────────────────────── */

/** The ceiling in a light bar, what was contracted over it, and what went past it in red. */
export function EventBudgetBar({ bar }: { bar: Omit<BudgetBar<unknown>, 'row'> }) {
  return (
    <span className="ev-budget-bar" aria-hidden="true">
      <span className="ev-budget-plan" style={{ width: `${bar.planPct}%` }} />
      {bar.spentPct > 0 && <span className="ev-budget-spent" style={{ width: `${bar.spentPct}%` }} />}
      {bar.overPct > 0 && <span className="ev-budget-over" style={{ left: `${bar.spentPct}%`, width: `${bar.overPct}%` }} />}
    </span>
  );
}

/* ──────────────────── The people of the party ───────────────────── */

/** Each person expected as a dot: who comes, who has not said, and the places nobody has yet. */
export function EventGuestField({ guests, expected }: { guests: readonly EventGuest[]; expected: number }) {
  const field = useMemo(() => guestField(guests, expected), [guests, expected]);
  const [pointed, setPointed] = useState<string | null>(null);
  const dotsRef = useRef<HTMLDivElement>(null);
  const clear = useCallback(() => setPointed(null), []);
  useTapOutside(dotsRef, pointed !== null, clear);
  const guest = pointed ? guests.find((g) => g.id === pointed) : undefined;
  const size = guest ? field.dots.filter((d) => d.guestId === guest.id).length : 0;

  return (
    <div className="ev-people">
      <div
        ref={dotsRef}
        className={`ev-people-dots${field.dots.length <= 160 ? ' ev-people-dots--few' : ''}${guest ? ' is-pointing' : ''}`}
        role="img"
        aria-label={`${plural(field.yes, 'pessoa confirmada', 'pessoas confirmadas')}, ${field.wait} sem resposta, ${plural(field.free, 'lugar livre', 'lugares livres')}`}
        onPointerLeave={(e) => e.pointerType === 'mouse' && clear()}
      >
        {field.dots.map((dot, i) => (
          <i
            key={i}
            className={`is-${dot.state}${dot.over ? ' is-over' : ''}${guest && dot.guestId === guest.id ? ' is-lit' : ''}`}
            onPointerEnter={() => setPointed(dot.guestId ?? null)}
          />
        ))}
      </div>
      <p className="ev-people-said" aria-hidden="true">
        {guest ? (
          <span><strong>{guest.name}</strong> {plural(size, 'pessoa', 'pessoas')}, {guest.rsvp === 'confirmado' ? 'confirmado' : 'sem resposta'}</span>
        ) : (
          <>
            <span><i className="is-yes" />{plural(field.yes, 'confirmado', 'confirmados')}</span>
            {field.wait > 0 && <span><i className="is-wait" />{field.wait} sem resposta</span>}
            {field.over > 0 && <span className="ev-txt-danger"><i className="is-yes is-over" />{field.over} além do previsto</span>}
            {field.free > 0 && <span><i className="is-free" />{plural(field.free, 'lugar livre', 'lugares livres')}</span>}
            {field.each > 1 && <span>Cada ponto são {field.each} pessoas.</span>}
          </>
        )}
      </p>
    </div>
  );
}

/* ────────────────────── Payer Split Bar ─────────────────────────── */

const PAYER_COLORS = ['--tc-azul', '--tc-laranja', '--tc-verde', '--tc-rosa', '--tc-roxo', '--tc-marrom'];
const payerColor = (i: number) => `var(${PAYER_COLORS[i % PAYER_COLORS.length]})`;

/** Who pays how much: a bar of the shares over one line for each of them. */
export function PayerSplit({
  rows,
  unassignedCents,
  currency,
  onRemove,
}: {
  rows: readonly PayerBreakdownRow[];
  unassignedCents: number;
  currency: CurrencyCode;
  onRemove?: (payer: string) => void;
}) {
  const total = rows.reduce((s, r) => s + r.totalCents, 0) + unassignedCents;

  return (
    <div className="ev-payer-split">
      {total > 0 && (
        <div className="ev-payer-track" aria-hidden="true">
          {rows.map((r, i) => r.totalCents > 0 && (
            <span key={r.payer} style={{ width: `${(r.totalCents / total) * 100}%`, background: payerColor(i) }} />
          ))}
        </div>
      )}
      <ul className="ev-payers">
        {rows.map((r, i) => (
          <li key={r.payer}>
            <i style={{ background: payerColor(i) }} />
            <span>{r.payer}</span>
            <strong>{r.totalCents > 0 ? formatMoney(r.totalCents, currency) : 'Nada ainda'}</strong>
            {onRemove && (
              <button type="button" className="ev-icon-btn ev-icon-btn--bare" aria-label={`Remover pagador ${r.payer}`} onClick={() => onRemove(r.payer)}>
                <CloseIcon size={14} />
              </button>
            )}
          </li>
        ))}
        {unassignedCents > 0 && (
          <li>
            <i />
            <span>Parcelas sem pagador</span>
            <strong>{formatMoney(unassignedCents, currency)}</strong>
          </li>
        )}
      </ul>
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
