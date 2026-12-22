import { useMemo, type CSSProperties } from 'react';
import { buildDayField, describeDay, formatClock, type DayBlock } from '../lib/dayField';

interface DayFieldProps {
  blocks: readonly DayBlock[];
  nowMinutes: number;
  /** Block to point out, from the list below the field. */
  highlighted: string | null;
  onHighlight: (key: string | null) => void;
  onSelect: (key: string) => void;
}

/**
 * Today as a field of dots: past quarters shrink, booked ones swell in the
 * colour of their event, the current one is lit. The list under it says the
 * same in words, so assistive tech gets one summary here instead of 72 dots.
 */
export function DayField({ blocks, nowMinutes, highlighted, onHighlight, onSelect }: DayFieldProps) {
  const hours = useMemo(() => buildDayField(blocks, nowMinutes), [blocks, nowMinutes]);
  const nowHour = Math.floor(nowMinutes / 60);

  return (
    <div
      className={`day-field${highlighted ? ' is-pointing' : ''}`}
      role="img"
      aria-label={`O dia em pontos. São ${formatClock(nowMinutes)}. ${describeDay(blocks, nowMinutes)}`}
      style={{ '--hours': hours.length } as CSSProperties}
      onMouseLeave={() => onHighlight(null)}
    >
      {hours.map(({ hour, dots }, i) => (
        <div key={hour} className="day-hour" style={{ '--i': i } as CSSProperties}>
          <div className="day-hour-dots">
            {dots.map(({ minute, past, now, block }) => (
              <span
                key={minute}
                className={`day-dot${past ? ' is-past' : ''}${now ? ' is-now' : ''}${block ? ' is-busy' : ''}${
                  block && block.key === highlighted ? ' is-lit' : ''
                }`}
                style={block?.color ? ({ '--dot': block.color } as CSSProperties) : undefined}
                title={block ? `${block.start} ${block.title || 'Sem título'}` : undefined}
                onMouseEnter={() => onHighlight(block?.key ?? null)}
                onClick={block ? () => onSelect(block.key) : undefined}
              />
            ))}
          </div>
          <span className={`day-hour-label${hour === nowHour ? ' is-now' : ''}`}>
            {hour === nowHour
              ? formatClock(nowMinutes)
              : hour % 3 === 0 && Math.abs(hour - nowHour) > 1
                ? `${hour}h`
                : ''}
          </span>
        </div>
      ))}
    </div>
  );
}
