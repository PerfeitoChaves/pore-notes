import type { CSSProperties } from 'react';
import { crispPath, PORE_ICON_MAP, parsePoreIconToken, poreIconViewBox } from '../data/poreIconCatalog';
import { iconStroke, PAGE_ICON_GRID, type IconSize } from '../lib/iconScale';
import { AnimatedEmoji } from './AnimatedEmoji';
import { FileDocIcon } from './Icons';

const ANIM_TOKEN_RE = /^:anim:([0-9a-f_]{1,24}):([^:\n]+):$/i;
/** Characters drawn by the emoji font, as opposed to symbols such as ★ that come from the text one. */
const EMOJI_RE = /\p{Emoji_Presentation}|\p{Regional_Indicator}|\uFE0F/u;

interface NoteIconProps {
  value?: string | null;
  /** The box, on the scale of lib/iconScale. Without it the icon follows the text around it. */
  size?: IconSize;
  className?: string;
  /** When `value` is empty, render the proprietary pore. FileDocIcon instead of nothing. */
  fallbackDoc?: boolean;
}

/**
 * Universal renderer for page, folder, template, callout and inline icons:
 * - `:icon:<id>:` / `:icon:<id>:<tint>:` -> pore. catalog SVG, thin line, crisp corners
 * - `:anim:<code>:<fallback>:` -> animated emoji
 * - plain string -> Unicode emoji
 *
 * All of them are given the same box (`--note-icon`), so swapping one kind for another never
 * changes the size of the icon or moves the text next to it.
 */
export function NoteIcon({ value, size, className, fallbackDoc = false }: NoteIconProps) {
  const wrap = (kind: string) => ({
    className: `pore-note-icon-wrap${kind}${className ? ` ${className}` : ''}`,
    style: size ? ({ '--note-icon': `var(--icon-${size})` } as CSSProperties) : undefined,
    'aria-hidden': true,
  });

  const parsed = parsePoreIconToken(value);
  const def = parsed && PORE_ICON_MAP.get(parsed.id);
  if (parsed && def) {
    // Drawn like the UI icons: thin lines with crisp corners. Only the accent detail
    // keeps a touch of colour.
    return (
      <span {...wrap(parsed.tint && parsed.tint !== 'theme' ? ` pore-icon-tint--${parsed.tint}` : '')}>
        <svg
          viewBox={poreIconViewBox(def)}
          fill="none"
          stroke="currentColor"
          strokeWidth={iconStroke(size ?? 16, PAGE_ICON_GRID)}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="pore-svg-icon pore-catalog-icon"
        >
          {def.strokes.map((d, i) => (
            <path key={`s${i}`} d={crispPath(d)} />
          ))}
          {def.accents?.map((d, i) => (
            <path key={`a${i}`} d={crispPath(d)} className="pore-ico-accent" />
          ))}
          {def.dots?.map(([cx, cy, r], i) => (
            <circle key={`d${i}`} cx={cx} cy={cy} r={r} className="pore-ico-accent-fill" />
          ))}
        </svg>
      </span>
    );
  }

  const text = typeof value === 'string' ? value.trim() : '';
  const anim = ANIM_TOKEN_RE.exec(text);
  if (anim) {
    return (
      <span {...wrap('')}>
        <AnimatedEmoji code={anim[1].toLowerCase()} fallback={anim[2]} />
      </span>
    );
  }
  if (text) {
    return <span {...wrap(EMOJI_RE.test(text) ? ' pore-note-icon-emoji' : ' pore-note-icon-glyph')}>{text}</span>;
  }

  if (fallbackDoc) {
    return (
      <span {...wrap('')}>
        <FileDocIcon size={size} />
      </span>
    );
  }

  return null;
}
