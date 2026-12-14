import { PORE_ICON_MAP, parsePoreIconToken } from '../data/poreIconCatalog';
import { squareCorners } from '../lib/squareCorners';
import { AnimatedEmoji } from './AnimatedEmoji';
import { FileDocIcon } from './Icons';

const ANIM_TOKEN_RE = /^:anim:([0-9a-f_]{1,24}):([^:\n]+):$/i;

/**
 * Callers size page icons for the slot they sit in (a tree row, a callout
 * chip, the page title). The glyph itself is drawn a step smaller so it reads
 * at the weight of the text and UI icons beside it rather than above them.
 */
const ICON_SCALE = 0.8;

/** The catalog is drawn with soft, generous corners; tighten them once per path. */
const crispCache = new Map<string, string>();
function crisp(d: string): string {
  let out = crispCache.get(d);
  if (out === undefined) {
    out = squareCorners(d);
    crispCache.set(d, out);
  }
  return out;
}

interface NoteIconProps {
  value?: string | null;
  size?: number;
  className?: string;
  /** When `value` is empty, render the proprietary pore. FileDocIcon instead of nothing. */
  fallbackDoc?: boolean;
}

/**
 * Universal renderer for page, folder, template, callout and inline icons:
 * - `:icon:<id>:` / `:icon:<id>:<tint>:` -> pore. catalog SVG, thin line, crisp corners
 * - `:anim:<code>:<fallback>:` -> animated emoji
 * - plain string -> legacy Unicode emoji
 */
export function NoteIcon({
  value,
  size = 16,
  className,
  fallbackDoc = false,
}: NoteIconProps) {
  const parsed = parsePoreIconToken(value);
  if (parsed) {
    const def = PORE_ICON_MAP.get(parsed.id);
    if (def) {
      // Drawn like the UI icons: thin lines with crisp corners, no tint fills
      // or soft second strokes. Only the accent detail keeps a touch of colour.
      const svgSize = Math.round(size * ICON_SCALE);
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
            strokeWidth={1.55}
            strokeLinecap="round"
            strokeLinejoin="round"
            shapeRendering="geometricPrecision"
            className="pore-svg-icon pore-catalog-icon"
          >
            {def.strokes.map((d, i) => (
              <path key={`s${i}`} d={crisp(d)} />
            ))}
            {def.accents?.map((d, i) => (
              <path key={`a${i}`} d={crisp(d)} className="pore-ico-accent" />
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
          <AnimatedEmoji
            code={anim[1].toLowerCase()}
            fallback={anim[2]}
            size={Math.round(size * ICON_SCALE)}
          />
        </span>
      );
    }
    if (value.trim()) {
      return (
        <span
          className={`pore-note-icon-wrap pore-note-icon-emoji${className ? ` ${className}` : ''}`}
          style={{ fontSize: `${Math.round(size * ICON_SCALE)}px` }}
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
        <FileDocIcon size={Math.round(size * ICON_SCALE)} />
      </span>
    );
  }

  return null;
}
