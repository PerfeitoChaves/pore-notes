import { useMemo, type CSSProperties } from 'react';
import { diffDaysIso, formatEventShortDatePt } from '../../lib/events';
import { buildRunUp, calendarSpan, describeRunUp, type RunUpMark } from '../../lib/eventRunUp';

/** The days pointed at, by a dot or by a row of the list under it. */
export interface PointedDays {
  from: string;
  to: string;
}

/**
 * The time until the event as dots, drawn as the day is on Meu Dia: what went by shrinks, what
 * has something to be done swells, today is lit and the day itself has a ring around it.
 */
export function EventRunUpField({
  eventDate,
  todayIso,
  marks,
  pointed,
  onPoint,
}: {
  eventDate: string;
  todayIso: string;
  marks: readonly RunUpMark[];
  pointed: PointedDays | null;
  onPoint: (days: PointedDays | null) => void;
}) {
  const run = useMemo(() => buildRunUp(eventDate, todayIso, marks), [eventDate, todayIso, marks]);
  if (!run) return null;

  const count = run.groups.length;
  const isLit = (from: string, to: string) => Boolean(pointed && pointed.from <= to && pointed.to >= from);
  const here = pointed && run.groups.flatMap((g) => g.dots).find((d) => d.from <= pointed.from && d.to >= pointed.to);
  const span = here && (here.from === here.to
    ? formatEventShortDatePt(here.from)
    : `${Number(here.from.slice(8))} a ${formatEventShortDatePt(here.to)}`);
  const names = here ? here.marks.filter((m) => !m.done).map((m) => m.title) : [];

  return (
    <div className="ev-run">
      <div
        className={`day-field ev-run-field${pointed ? ' is-pointing' : ''}`}
        role="img"
        aria-label={`O caminho até o dia em pontos. ${describeRunUp(run)}`}
        style={{ '--hours': count, '--per-row': Math.ceil(count / (count > 18 ? 3 : 2)) } as CSSProperties}
        onMouseLeave={() => onPoint(null)}
      >
        {run.groups.map((group, i) => (
          <div key={group.key} className="day-hour" style={{ '--i': i } as CSSProperties}>
            <div className="day-hour-dots">
              {group.dots.map((dot) => (
                <span
                  key={dot.from}
                  className={[
                    'day-dot',
                    dot.past && 'is-past',
                    dot.now && 'is-now',
                    dot.day && 'is-day',
                    dot.state !== 'free' && 'is-busy',
                    dot.state === 'late' && 'is-late',
                    dot.state === 'done' && 'is-done',
                    dot.state !== 'free' && isLit(dot.from, dot.to) && 'is-lit',
                  ].filter(Boolean).join(' ')}
                  onMouseEnter={() => onPoint(dot.state === 'free' ? null : { from: dot.from, to: dot.to })}
                  onClick={dot.state === 'free' ? undefined : () => onPoint({ from: dot.from, to: dot.to })}
                />
              ))}
            </div>
            <span className={`day-hour-label${group.dots.some((d) => d.now) || i === count - 1 ? ' is-now' : ''}`}>
              {group.label}
            </span>
          </div>
        ))}
      </div>
      <p className="ev-run-caption" aria-hidden="true">
        {here && span ? (
          <><strong>{span}</strong> {names.length > 0 ? names.join(', ') : 'tudo feito'}</>
        ) : run.unit === 'week' ? 'Cada ponto é uma semana.' : 'Cada ponto é um dia.'}
      </p>
    </div>
  );
}

/** What is said under the count of days. */
export function runUpSentence(eventDate: string, todayIso: string, marks: readonly RunUpMark[]): string {
  const days = diffDaysIso(todayIso, eventDate);
  if (!eventDate || days < 0) return '';
  const late = marks.filter((m) => !m.done && m.date < todayIso).length;
  const soon = marks.filter((m) => !m.done && m.date >= todayIso && diffDaysIso(todayIso, m.date) <= 7).length;
  const span = calendarSpan(todayIso, eventDate);
  const said = [
    span && `São ${span}.`,
    late > 0 && (late === 1 ? '1 prazo já passou.' : `${late} prazos já passaram.`),
    soon > 0 ? (soon === 1 ? '1 vence nos próximos 7 dias.' : `${soon} vencem nos próximos 7 dias.`) : late === 0 && 'Nada vence nos próximos 7 dias.',
  ];
  return said.filter(Boolean).join(' ');
}
