import { type ReactNode } from 'react';
import { diffDaysIso, formatEventShortDatePt, type EventVendorPayment } from '../../lib/events';
import { formatMoney, type CurrencyCode } from '../../lib/finances';
import { useContextMenu, useMenuButton, type MenuEntry } from '../ContextMenu';
import { CheckIcon, EditIcon, MoreHorizontalIcon, SearchIcon, TrashIcon } from '../Icons';

/** The square that marks something as done. */
export function EventCheck({
  done,
  label,
  disabled,
  onToggle,
}: {
  done: boolean;
  label: string;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={`ev-check${done ? ' is-checked' : ''}`}
      disabled={disabled}
      aria-label={label}
      onClick={onToggle}
    >
      {done && <CheckIcon size={12} />}
    </button>
  );
}

/**
 * One line of a list of the event: a mark, what it is, and what goes at the end of it. With
 * `onOpen` the text opens it, so on a phone the pencil is not needed; without it, only the bin is there.
 */
export function EventRow({
  done = false,
  check,
  title,
  meta,
  note,
  side,
  late = false,
  links,
  name,
  onOpen,
  onEdit,
  onDelete,
  menu,
  pointed = false,
  onPoint,
  item,
}: {
  done?: boolean;
  check?: ReactNode;
  title: ReactNode;
  /** Short facts, each in a span of its own. */
  meta?: ReactNode;
  note?: string;
  side?: ReactNode;
  late?: boolean;
  links?: ReactNode;
  /** For the labels of the actions. */
  name: string;
  onOpen?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  /** What else can be done with it, in a menu at the end of the line and by right click. */
  menu?: () => (MenuEntry | false | null | undefined)[];
  pointed?: boolean;
  onPoint?: (on: boolean) => void;
  /** Who it is, when it can go from one list to another: it is seen going there. */
  item?: string;
}) {
  const openMenu = useMenuButton();
  const contextMenu = useContextMenu();
  const open = onOpen ?? onEdit;
  const text = (
    <>
      <span className="ev-item-title">{title}</span>
      {meta && <span className="ev-item-meta">{meta}</span>}
      {note && <span className="ev-item-note">{note}</span>}
    </>
  );
  return (
    <li
      className={`ev-item${done ? ' is-done' : ''}${pointed ? ' is-pointed' : ''}`}
      data-item={item}
      // Not the mouse events: those leave a row after the mouse is already on what it points at.
      onPointerEnter={onPoint && (() => onPoint(true))}
      onPointerLeave={onPoint && (() => onPoint(false))}
      onContextMenu={menu && contextMenu(menu)}
    >
      {check}
      {open ? (
        <button type="button" className="ev-item-text" onClick={open}>{text}</button>
      ) : (
        <div className="ev-item-text">{text}</div>
      )}
      {links}
      {side && <span className={`ev-item-side${late ? ' is-late' : ''}`}>{side}</span>}
      {(onEdit || onDelete) && (
        <span className={`ev-item-actions${open ? ' has-open' : ''}`}>
          {onEdit && (
            <button type="button" className="ev-icon-btn ev-icon-btn--bare" aria-label={`Editar ${name}`} onClick={onEdit}>
              <EditIcon size={14} />
            </button>
          )}
          {onDelete && (
            <button type="button" className="ev-icon-btn ev-icon-btn--bare ev-icon-btn--danger" aria-label={`Excluir ${name}`} onClick={onDelete}>
              <TrashIcon size={14} />
            </button>
          )}
        </span>
      )}
      {menu && (
        <button type="button" className="ev-icon-btn ev-icon-btn--bare" aria-label={`Mais ações de ${name}`} onClick={openMenu(menu)}>
          <MoreHorizontalIcon size={16} />
        </button>
      )}
    </li>
  );
}

/** A number of the event with what it means under it, in a strip of them. */
export function EventFigure({
  label,
  value,
  sub,
  pct,
  tone,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  pct?: number;
  tone?: 'ok' | 'danger';
}) {
  return (
    <div className="ev-metric-cell">
      <span className="ev-kpi-label">{label}</span>
      {typeof value === 'string' || typeof value === 'number' ? (
        <strong className={`ev-kpi-value${tone ? ` ev-kpi-value--${tone}` : ''}`}>{value}</strong>
      ) : (
        value
      )}
      {pct !== undefined && <EventBar pct={pct} tone={tone === 'danger' ? 'danger' : undefined} />}
      {sub && <span className="ev-kpi-sub">{sub}</span>}
    </div>
  );
}

export function EventBar({ pct, tone, color }: { pct: number; tone?: 'ok' | 'danger'; color?: string }) {
  return (
    <div className="ev-progress ev-progress--xs">
      <div
        className={`ev-progress-fill${tone ? ` ev-progress-fill--${tone}` : ''}`}
        style={{ width: `${Math.max(0, Math.min(100, pct))}%`, ...(color && !tone ? { background: color } : {}) }}
      />
    </div>
  );
}

/** A part of a page of the event: its name, how much of it is done, what can be done with it. */
export function EventSection({
  icon,
  title,
  count,
  action,
  children,
  className,
}: {
  icon?: ReactNode;
  title: string;
  count?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`ev-section${className ? ` ${className}` : ''}`}>
      <div className="ev-section-head">
        <h2>
          {icon}
          {title}
          {count !== undefined && <span>{count}</span>}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function EventEmpty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <p className="ev-none">
      <strong>{title}</strong> {children}
    </p>
  );
}

/** When something is due: how far it is, and the day under it. What is done only keeps its day. */
export function EventWhen({ date, todayIso, done = false, time }: { date: string; todayIso: string; done?: boolean; time?: string }) {
  const days = diffDaysIso(todayIso, date);
  const day = `${formatEventShortDatePt(date)}${time ? `, ${time}` : ''}`;
  if (done) return <span>{day}</span>;
  const far =
    days === 0 ? 'Hoje' : days === 1 ? 'Amanhã' : days === -1 ? 'Ontem' : days < 0 ? `Há ${-days} dias` : `Em ${days} dias`;
  return (
    <>
      <strong>{far}</strong>
      <span>{day}</span>
    </>
  );
}

export function EventSearch({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  /** What it looks for, shown while it is empty. */
  label: string;
}) {
  return (
    <span className="ev-search-wrap">
      <SearchIcon size={14} className="ev-search-icon" />
      <input type="search" className="ev-search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} />
    </span>
  );
}

export function EventSelect<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <select className="ev-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([id, text]) => (
        <option key={id} value={id}>{text}</option>
      ))}
    </select>
  );
}

/** An instalment: paid or not, how much, and whether Finanças has it too. */
export function EventPaymentRow({
  payment,
  title,
  currency,
  todayIso,
  readOnly,
  onToggle,
  onSync,
  pointed,
  onPoint,
}: {
  payment: EventVendorPayment;
  /** Whose it is, where that is not said around it. */
  title?: ReactNode;
  currency: CurrencyCode;
  todayIso: string;
  readOnly: boolean;
  onToggle: () => void;
  onSync: () => void;
  pointed?: boolean;
  onPoint?: (on: boolean) => void;
}) {
  const late = !payment.paid && payment.dueDate < todayIso;
  const linked = Boolean(payment.linkedFinanceItemId);
  return (
    <EventRow
      name={payment.label}
      done={payment.paid}
      pointed={pointed}
      onPoint={onPoint}
      check={
        <EventCheck
          done={payment.paid}
          disabled={readOnly}
          label={payment.paid ? `Desmarcar ${payment.label}` : `Marcar ${payment.label} como pago`}
          onToggle={onToggle}
        />
      }
      title={title ?? payment.label}
      meta={
        <>
          {title && <span>{payment.label}</span>}
          <span className={late ? 'ev-txt-danger' : undefined}>
            {late ? 'Venceu em ' : payment.paid ? '' : 'Vence em '}
            {formatEventShortDatePt(payment.dueDate)}
          </span>
          {payment.method && <span>{payment.method}</span>}
          {payment.paidBy && <span>{payment.paidBy}</span>}
        </>
      }
      side={
        <>
          <strong>{formatMoney(payment.amountCents, currency)}</strong>
          {!readOnly && (
            <button type="button" className={`ev-link-action${linked ? ' is-linked' : ''}`} onClick={onSync}>
              {linked ? 'Em Finanças ✓' : 'Lançar em Finanças'}
            </button>
          )}
        </>
      }
    />
  );
}
