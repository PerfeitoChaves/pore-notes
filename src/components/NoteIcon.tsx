import { useId } from 'react';
import { PORE_ICON_MAP, parsePoreIconToken } from '../data/poreIconCatalog';
import { AnimatedEmoji } from './AnimatedEmoji';
import { FileDocIcon } from './Icons';

const ANIM_TOKEN_RE = /^:anim:([0-9a-f_]{1,24}):([^:\n]+):$/i;

interface NoteIconProps {
  value?: string | null;
  size?: number;
  className?: string;
  /** When `value` is empty, render the proprietary pore. FileDocIcon instead of nothing. */
  fallbackDoc?: boolean;
}

/**
 * Universal renderer for page, folder, template, callout and inline icons:
 * - `:icon:<id>:` / `:icon:<id>:<tint>:` -> proprietary pore. rounded 32x32 Hi-DPI SVG
 * - `:anim:<code>:<fallback>:` -> animated emoji
 * - plain string -> legacy Unicode emoji
 */
export function NoteIcon({
  value,
  size = 16,
  className,
  fallbackDoc = false,
}: NoteIconProps) {
  const rawUid = useId();
  const uid = `pgn-${rawUid.replace(/[^a-zA-Z0-9]/g, '')}`;

  const parsed = parsePoreIconToken(value);
  if (parsed) {
    const def = PORE_ICON_MAP.get(parsed.id);
    if (def) {
      const svgSize = Math.round(size * 1.38);
      const tintCls =
        parsed.tint && parsed.tint !== 'theme' ? ` pore-icon-tint--${parsed.tint}` : '';
      return (
        <span
          className={`pore-note-icon-wrap${tintCls}${className ? ` ${className}` : ''}`}
          aria-hidden="true"
        >
          <svg
            width={svgSize}
            height={svgSize}
            viewBox="2.2 2.2 27.6 27.6"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.15}
            strokeLinecap="round"
            strokeLinejoin="round"
            shapeRendering="geometricPrecision"
            style={{ ['--icon-tint-paint' as string]: `url(#${uid})` }}
            className="pore-svg-icon pore-catalog-icon"
          >
            <defs>
              <linearGradient
                id={uid}
                x1="4"
                y1="4"
                x2="28"
                y2="28"
                gradientUnits="userSpaceOnUse"
              >
                <stop
                  offset="0%"
                  style={{ stopColor: 'var(--icon-accent)', stopOpacity: 0.28 }}
                />
                <stop
                  offset="100%"
                  style={{ stopColor: 'var(--icon-accent)', stopOpacity: 0.06 }}
                />
              </linearGradient>
            </defs>
            {def.tints?.map((d, i) => (
              <path key={`t${i}`} d={d} className="pore-ico-tint" />
            ))}
            {def.softStrokes?.map((d, i) => (
              <path key={`ss${i}`} d={d} className="pore-ico-soft-stroke" />
            ))}
            {def.strokes.map((d, i) => (
              <path key={`s${i}`} d={d} />
            ))}
            {def.accents?.map((d, i) => (
              <path key={`a${i}`} d={d} className="pore-ico-accent" />
            ))}
            {def.dots?.map(([cx, cy, r], i) => (
              <circle key={`d${i}`} cx={cx} cy={cy} r={r} className="pore-ico-accent-fill" />
            ))}
          </svg>
        </span>
      );
    }
  }

  if (value && typeof value === 'string') {
    const anim = ANIM_TOKEN_RE.exec(value.trim());
    if (anim) {
      return (
        <span
          className={`pore-note-icon-wrap${className ? ` ${className}` : ''}`}
          aria-hidden="true"
        >
          <AnimatedEmoji code={anim[1].toLowerCase()} fallback={anim[2]} size={size} />
        </span>
      );
    }
    if (value.trim()) {
      return (
        <span
          className={`pore-note-icon-wrap pore-note-icon-emoji${className ? ` ${className}` : ''}`}
          style={{ fontSize: `${Math.round(size * 1.2)}px` }}
          aria-hidden="true"
        >
          {value}
        </span>
      );
    }
  }

  if (fallbackDoc) {
    return (
      <span
        className={`pore-note-icon-wrap${className ? ` ${className}` : ''}`}
        aria-hidden="true"
      >
        <FileDocIcon size={size} />
      </span>
    );
  }

  return null;
}
