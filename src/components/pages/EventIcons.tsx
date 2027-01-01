import type { CSSProperties, ReactNode } from 'react';
import {
  getEventCategoryMeta,
  type EventCategoryId,
  type EventPresetKind,
} from '../../lib/events';
import { iconStroke, UI_GRID, type IconSize } from '../../lib/iconScale';

interface SvgWrapProps {
  size: IconSize;
  className?: string;
  children: ReactNode;
}

function EvSvg({ size, className, children }: SvgWrapProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${UI_GRID} ${UI_GRID}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={iconStroke(size, UI_GRID)}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`ev-icon${className ? ` ${className}` : ''}`}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/* ───────────────────── Preset Emblems ───────────────────── */

export const EVENT_PRESET_COLORS: Record<EventPresetKind, string> = {
  wedding: '#9c6644',
  party: '#b56576',
  corporate: '#4d6f9e',
  trip: '#4f7d7a',
  custom: '#7a5fa1',
};

export function EventPresetIcon({
  preset,
  size = 16,
  className,
}: {
  preset: EventPresetKind;
  size?: IconSize;
  className?: string;
}) {
  switch (preset) {
    case 'wedding':
      return (
        <EvSvg size={size} className={className}>
          <circle cx="9.2" cy="14.5" r="4.8" />
          <circle cx="14.8" cy="14.5" r="4.8" />
          <path d="M12 4.6l2.4 2.4L12 9.4 9.6 7z" />
        </EvSvg>
      );
    case 'party':
      return (
        <EvSvg size={size} className={className}>
          <path d="M6.2 6.4l4 1.1-1.1 5.6a2.3 2.3 0 0 1-4.5-1.1z" />
          <path d="M7.2 14.3L5.6 19.6M4.2 19.6l3.2.8" />
          <path d="M17.8 6.4l-4 1.1 1.1 5.6a2.3 2.3 0 0 0 4.5-1.1z" />
          <path d="M16.8 14.3l1.6 5.3M16.6 20.4l3.2-.8" />
          <line x1="12" y1="3.4" x2="12" y2="5.4" />
        </EvSvg>
      );
    case 'corporate':
      return (
        <EvSvg size={size} className={className}>
          <rect x="4" y="5" width="16" height="11" rx="2" />
          <line x1="8" y1="20" x2="16" y2="20" />
          <line x1="12" y1="16" x2="12" y2="20" />
          <path d="M8.5 11.8l2.2-2.2 1.8 1.8 3-3" />
        </EvSvg>
      );
    case 'trip':
      return (
        <EvSvg size={size} className={className}>
          <circle cx="12" cy="12" r="8.5" />
          <polygon points="15.4 8.6 13.4 13.4 8.6 15.4 10.6 10.6 15.4 8.6" />
        </EvSvg>
      );
    case 'custom':
    default:
      return (
        <EvSvg size={size} className={className}>
          <rect x="3.5" y="4.5" width="17" height="16" rx="2.5" />
          <line x1="8" y1="2.5" x2="8" y2="6.5" />
          <line x1="16" y1="2.5" x2="16" y2="6.5" />
          <line x1="3.5" y1="9.5" x2="20.5" y2="9.5" />
          <path d="M12 12l.95 2.1 2.1.95-2.1.95-.95 2.1-.95-2.1-2.1-.95 2.1-.95z" />
        </EvSvg>
      );
  }
}

export function EventPresetBadge({
  preset,
  size = 'md',
}: {
  preset: EventPresetKind;
  size?: 'sm' | 'md' | 'lg';
}) {
  const iconSize: IconSize = size === 'sm' ? 14 : size === 'lg' ? 20 : 16;
  const color = EVENT_PRESET_COLORS[preset];
  return (
    <span
      className={`ev-preset-badge ev-preset-badge--${size}`}
      style={{ '--ev-badge-color': color } as CSSProperties}
      aria-hidden="true"
    >
      <EventPresetIcon preset={preset} size={iconSize} />
    </span>
  );
}

/* ───────────────────── 11 Category Icons ───────────────────── */

export function EventCategoryIcon({
  category,
  size = 14,
  className,
}: {
  category: EventCategoryId;
  size?: IconSize;
  className?: string;
}) {
  switch (category) {
    case 'local':
      // Ceremony arch
      return (
        <EvSvg size={size} className={className}>
          <path d="M5 20.5v-8.8a7 7 0 0 1 14 0v8.8" />
          <path d="M8.5 20.5v-8.5a3.5 3.5 0 0 1 7 0v8.5" />
          <line x1="3" y1="20.5" x2="21" y2="20.5" />
        </EvSvg>
      );
    case 'buffet':
      // Cloche dome + tray
      return (
        <EvSvg size={size} className={className}>
          <path d="M4 16.5a8 8 0 0 1 16 0" />
          <line x1="2.5" y1="16.5" x2="21.5" y2="16.5" />
          <line x1="12" y1="6.5" x2="12" y2="8.5" />
          <circle cx="12" cy="5.5" r="1" fill="currentColor" stroke="none" />
          <line x1="6" y1="19.5" x2="18" y2="19.5" />
        </EvSvg>
      );
    case 'decoracao':
      // Botanical blossom
      return (
        <EvSvg size={size} className={className}>
          <circle cx="12" cy="9" r="3" />
          <path d="M12 12v8.5" />
          <path d="M12 16c-3.2 0-5.2-1.8-5.5-4.4 2.8.1 4.8 1.5 5.5 4.4z" />
          <path d="M12 17.5c3.2 0 5.2-1.8 5.5-4.4-2.8.1-4.8 1.5-5.5 4.4z" />
        </EvSvg>
      );
    case 'foto_video':
      // Camera
      return (
        <EvSvg size={size} className={className}>
          <path d="M4 8.5h3l1.6-2.5h6.8L17 8.5h3a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5V10A1.5 1.5 0 0 1 4 8.5z" />
          <circle cx="12" cy="14" r="3.4" />
        </EvSvg>
      );
    case 'musica':
      // Beamed music notes
      return (
        <EvSvg size={size} className={className}>
          <path d="M9 17.5V6.5l10-2v11" />
          <circle cx="6.8" cy="17.5" r="2.2" />
          <circle cx="16.8" cy="15.5" r="2.2" />
        </EvSvg>
      );
    case 'traje_beleza':
      // Elegant hanger / gown sparkle
      return (
        <EvSvg size={size} className={className}>
          <path d="M8.5 4.5l3.5 3.6 3.5-3.6" />
          <path d="M9.4 8.2L6.2 19a1 1 0 0 0 1 1.3h9.6a1 1 0 0 0 1-1.3l-3.2-10.8z" />
          <line x1="8" y1="12.6" x2="16" y2="12.6" />
        </EvSvg>
      );
    case 'cerimonial':
      // Clipboard with checkmark
      return (
        <EvSvg size={size} className={className}>
          <rect x="5" y="4.5" width="14" height="16.5" rx="2" />
          <path d="M9 4.5h6a1 1 0 0 1 1 1v1H8v-1a1 1 0 0 1 1-1z" />
          <path d="M8.8 13.5l2.2 2.2 4.2-4.2" />
        </EvSvg>
      );
    case 'convites':
      // Wax-sealed envelope
      return (
        <EvSvg size={size} className={className}>
          <rect x="3" y="6" width="18" height="12.5" rx="2" />
          <path d="M3.5 7l8.5 6.2L20.5 7" />
          <circle cx="12" cy="13.2" r="1.4" fill="currentColor" stroke="none" />
        </EvSvg>
      );
    case 'documentos':
      // Legal document & seal
      return (
        <EvSvg size={size} className={className}>
          <path d="M6 3.5h8.5L19 8v12.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1z" />
          <path d="M14 3.5V8.5h5" />
          <line x1="8.5" y1="12.5" x2="15.5" y2="12.5" />
          <line x1="8.5" y1="16" x2="13.5" y2="16" />
        </EvSvg>
      );
    case 'hospedagem':
      // Travel luggage / suite
      return (
        <EvSvg size={size} className={className}>
          <rect x="4" y="7.5" width="16" height="12" rx="2" />
          <path d="M9 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5.5v2" />
          <line x1="8.5" y1="7.5" x2="8.5" y2="19.5" />
          <line x1="15.5" y1="7.5" x2="15.5" y2="19.5" />
        </EvSvg>
      );
    case 'outros':
    default:
      // Wrapped gift / favor
      return (
        <EvSvg size={size} className={className}>
          <rect x="4" y="9" width="16" height="11.5" rx="1.8" />
          <line x1="12" y1="9" x2="12" y2="20.5" />
          <line x1="4" y1="13.2" x2="20" y2="13.2" />
          <path d="M12 9c-1.5-3.2-4.8-3.2-4.8-1.2S10.2 9 12 9zm0 0c1.5-3.2 4.8-3.2 4.8-1.2S13.8 9 12 9z" />
        </EvSvg>
      );
  }
}

export function EventCategoryBadge({
  category,
  size = 'sm',
}: {
  category: EventCategoryId;
  size?: 'xs' | 'sm' | 'md';
}) {
  const meta = getEventCategoryMeta(category);
  const iconSize: IconSize = size === 'xs' ? 12 : size === 'md' ? 16 : 14;
  return (
    <span
      className={`ev-cat-badge ev-cat-badge--${size}`}
      style={{ '--ev-badge-color': meta.color } as CSSProperties}
      aria-hidden="true"
    >
      <EventCategoryIcon category={category} size={iconSize} />
    </span>
  );
}
