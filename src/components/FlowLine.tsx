import '../styles/flow-line.css';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { useTapOutside } from '../hooks/useTapOutside';

export interface FlowPoint {
  key: string;
  /** From 0 to 1, left to right. */
  at: number;
  value: number;
}

export interface FlowTick {
  at: number;
  label: string;
  strong?: boolean;
}

type Tone = 'ok' | 'danger' | 'accent';
const COLORS: Record<Tone, string> = { ok: 'var(--ok)', danger: 'var(--danger)', accent: 'var(--icon-accent)' };

const SIDE = 12;
const TOP = 20;
const BOTTOM = 28;
/** Closer than this, two labels under the line would touch. */
const TICK_ROOM = 38;

type Spot = { x: number; y: number };

/** Level where nothing changes, and an S where it does. */
function curve(spots: readonly Spot[]): string {
  return spots
    .map((s, i) => {
      const end = `${s.x.toFixed(1)} ${s.y.toFixed(1)}`;
      if (i === 0) return `M ${end}`;
      const before = spots[i - 1];
      const middle = ((before.x + s.x) / 2).toFixed(1);
      return `C ${middle} ${before.y.toFixed(1)}, ${middle} ${s.y.toFixed(1)}, ${end}`;
    })
    .join(' ');
}

/** The labels that fit, the strong ones first. */
function ticksThatFit(ticks: readonly FlowTick[], width: number): FlowTick[] {
  const kept: FlowTick[] = [];
  for (const tick of [...ticks.filter((t) => t.strong), ...ticks.filter((t) => !t.strong)]) {
    if (kept.every((k) => Math.abs(k.at - tick.at) * width >= TICK_ROOM)) kept.push(tick);
  }
  return kept;
}

/**
 * Money along time as one line that draws itself, with a light fill under it. The mouse, or a
 * finger that slides over it, chooses a point; what is said about it is up to who draws it.
 */
export function FlowLine({
  label,
  points,
  tone,
  level,
  today = -1,
  dottedAhead = false,
  marks = [],
  ticks,
  active,
  onActive,
}: {
  label: string;
  points: readonly FlowPoint[];
  tone: Tone;
  /** A dashed line to compare with. */
  level?: { value: number; label?: string };
  /** The point of today, if it is in it. */
  today?: number;
  /** What comes after today is only planned, and is drawn in dots. */
  dottedAhead?: boolean;
  marks?: readonly { index: number; tone: Tone }[];
  ticks: readonly FlowTick[];
  active: number | null;
  onActive: (index: number | null) => void;
}) {
  const gradient = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  // Drawn at its real size, so that the letters are never shrunk with it.
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => setWidth(Math.round(box.clientWidth));
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(box);
    return () => watcher.disconnect();
  }, []);

  // It is drawn when it is looked at: it can be far down the page.
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const box = boxRef.current;
    if (!box || seen) return;
    const watcher = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { threshold: 0.5 });
    watcher.observe(box);
    return () => watcher.disconnect();
  }, [seen]);

  const clear = useCallback(() => onActive(null), [onActive]);
  useTapOutside(boxRef, active !== null, clear);

  const height = Math.round(Math.min(220, Math.max(168, width * 0.28)));
  const innerW = Math.max(1, width - SIDE * 2);
  const floor = height - BOTTOM;

  const values = points.map((p) => p.value);
  const low = Math.min(0, ...values);
  const high = Math.max(100, level?.value ?? 0, ...values);
  const room = (high - low) * 0.12;
  const bottom = low < 0 ? low - room : low;
  const span = high + room - bottom;
  const yAt = (value: number) => floor - ((value - bottom) / span) * (floor - TOP);
  const xAt = (at: number) => SIDE + at * innerW;

  const spots = points.map((p) => ({ x: xAt(p.at), y: yAt(p.value) }));
  const split = dottedAhead && today >= 0 ? today : spots.length - 1;
  const sure = spots.slice(0, split + 1);
  const ahead = spots.slice(split);
  const under = (part: readonly Spot[]) => `${curve(part)} L ${part[part.length - 1].x.toFixed(1)} ${floor} L ${part[0].x.toFixed(1)} ${floor} Z`;
  const color = COLORS[tone];
  const now = today >= 0 ? spots[today] : undefined;
  const chosen = active !== null ? spots[active] : undefined;

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const at = (e.clientX - e.currentTarget.getBoundingClientRect().left - SIDE) / innerW;
    let nearest = 0;
    points.forEach((p, i) => {
      if (Math.abs(p.at - at) < Math.abs(points[nearest].at - at)) nearest = i;
    });
    onActive(nearest);
  };

  return (
    <div ref={boxRef} className={`flow-line${seen ? ' is-seen' : ''}`} style={{ height }}>
      {width > 0 && spots.length > 0 && (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={label}
          onPointerDown={pick}
          onPointerMove={pick}
          onPointerLeave={(e) => e.pointerType === 'mouse' && clear()}
          onPointerCancel={clear}
        >
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.16" />
              <stop offset="100%" stopColor={color} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {level && <line className="flow-level" x1={SIDE} x2={width - SIDE} y1={yAt(level.value)} y2={yAt(level.value)} />}

          {now && (
            <>
              <line className="flow-today" x1={now.x} x2={now.x} y1={TOP} y2={floor} />
              <text className="flow-note flow-note--today" x={Math.min(width - 16, Math.max(16, now.x))} y={12} textAnchor="middle">Hoje</text>
            </>
          )}

          <g className="flow-ink">
            {sure.length > 1 && <path d={under(sure)} fill={`url(#${gradient})`} />}
            {ahead.length > 1 && <path d={under(ahead)} fill={`url(#${gradient})`} opacity="0.6" />}
            <path className="flow-stroke" d={curve(sure)} stroke={color} />
            {ahead.length > 1 && <path className="flow-stroke flow-stroke--ahead" d={curve(ahead)} stroke={color} />}
          </g>

          {marks.map((m) => spots[m.index] && (
            <circle key={m.index} className="flow-dot flow-mark" cx={spots[m.index].x} cy={spots[m.index].y} r="4.5" fill={COLORS[m.tone]} />
          ))}

          {chosen && active !== null && (
            <>
              <line className="flow-chosen" x1={chosen.x} x2={chosen.x} y1={TOP} y2={floor} />
              <circle className="flow-dot" cx={chosen.x} cy={chosen.y} r="5" fill={values[active] < 0 ? COLORS.danger : color} />
            </>
          )}

          {level?.label && (
            <text className="flow-note flow-note--level" x={now && now.x < width * 0.4 ? now.x + 8 : SIDE} y={yAt(level.value) - 6}>{level.label}</text>
          )}

          {ticksThatFit(ticks, innerW).map((t) => (
            <text
              key={t.at}
              className={`flow-tick${t.strong ? ' is-strong' : ''}`}
              x={xAt(t.at)}
              y={height - 7}
              textAnchor={t.at < 0.02 ? 'start' : t.at > 0.98 ? 'end' : 'middle'}
            >
              {t.label}
            </text>
          ))}
        </svg>
      )}
    </div>
  );
}
