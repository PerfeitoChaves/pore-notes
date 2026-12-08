import { useId } from 'react';

export type EmptyStateArtKind =
  | 'blank-page'
  | 'project-folder'
  | 'search-empty'
  | 'archive-box'
  | 'clean-trash'
  | 'calm-horizon';

interface EmptyStateArtProps {
  kind: EmptyStateArtKind;
  size?: number;
  className?: string;
}

/**
 * Proprietary minimalist rounded duotone illustrations reactive to `--icon-accent` & `--ink-primary`.
 */
export function EmptyStateArt({ kind, size = 96, className }: EmptyStateArtProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `empty-grad-${uid}`;
  const softId = `empty-soft-${uid}`;

  return (
    <svg
      width={size}
      height={Math.round(size * 0.8)}
      viewBox="0 0 120 96"
      fill="none"
      aria-hidden="true"
      shapeRendering="geometricPrecision"
      className={`pore-empty-art${className ? ` ${className}` : ''}`}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--icon-accent)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--icon-accent)" stopOpacity="0.06" />
        </linearGradient>
        <linearGradient id={softId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--ink-primary)" stopOpacity="0.08" />
          <stop offset="100%" stopColor="var(--icon-accent)" stopOpacity="0.14" />
        </linearGradient>
      </defs>

      {kind === 'blank-page' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <ellipse cx="60" cy="84" rx="34" ry="5" fill="var(--icon-accent)" fillOpacity="0.1" />
          <rect
            x="28"
            y="16"
            width="52"
            height="62"
            rx="14"
            transform="rotate(-5 54 47)"
            fill={`url(#${softId})`}
            stroke="var(--ink-primary)"
            strokeOpacity="0.14"
            strokeWidth="1.8"
          />
          <rect
            x="36"
            y="14"
            width="52"
            height="62"
            rx="14"
            fill="var(--bg-canvas)"
            stroke="var(--ink-primary)"
            strokeOpacity="0.32"
            strokeWidth="2"
          />
          <rect
            x="44"
            y="24"
            width="20"
            height="12"
            rx="6"
            fill={`url(#${gradId})`}
            stroke="var(--icon-accent)"
            strokeOpacity="0.65"
            strokeWidth="1.8"
          />
          <line x1="45" y1="45" x2="78" y2="45" stroke="var(--ink-primary)" strokeOpacity="0.24" strokeWidth="2.1" />
          <line x1="45" y1="54" x2="72" y2="54" stroke="var(--ink-primary)" strokeOpacity="0.18" strokeWidth="2.1" />
          <line x1="45" y1="63" x2="62" y2="63" stroke="var(--icon-accent)" strokeOpacity="0.55" strokeWidth="2.1" />
          <circle
            cx="88"
            cy="24"
            r="9"
            fill={`url(#${gradId})`}
            stroke="var(--icon-accent)"
            strokeOpacity="0.7"
            strokeWidth="1.8"
          />
          <path d="M88 20.5 V27.5 M84.5 24 H91.5" stroke="var(--icon-accent)" strokeWidth="2" />
        </g>
      )}

      {kind === 'project-folder' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <ellipse cx="60" cy="84" rx="38" ry="5" fill="var(--icon-accent)" fillOpacity="0.1" />
          <rect
            x="34"
            y="16"
            width="28"
            height="24"
            rx="7"
            transform="rotate(-7 48 28)"
            fill="var(--bg-canvas)"
            stroke="var(--ink-primary)"
            strokeOpacity="0.22"
            strokeWidth="1.7"
          />
          <rect
            x="58"
            y="14"
            width="28"
            height="26"
            rx="7"
            transform="rotate(6 72 27)"
            fill={`url(#${gradId})`}
            stroke="var(--icon-accent)"
            strokeOpacity="0.55"
            strokeWidth="1.8"
          />
          <path
            d="M22 36 C 22 30.5, 26.5 26, 32 26 H 47 C 50 26, 52.5 27.6, 54 30 L 56.5 34 H 88 C 93.5 34, 98 38.5, 98 44 V 66 C 98 72.6, 92.6 78, 86 78 H 34 C 27.4 78, 22 72.6, 22 66 Z"
            fill={`url(#${gradId})`}
            stroke="var(--ink-primary)"
            strokeOpacity="0.34"
            strokeWidth="2"
          />
          <line x1="36" y1="54" x2="66" y2="54" stroke="var(--icon-accent)" strokeOpacity="0.65" strokeWidth="2.2" />
          <line x1="36" y1="63" x2="54" y2="63" stroke="var(--ink-primary)" strokeOpacity="0.22" strokeWidth="2" />
        </g>
      )}

      {kind === 'search-empty' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <rect
            x="24"
            y="22"
            width="54"
            height="46"
            rx="13"
            fill={`url(#${softId})`}
            stroke="var(--ink-primary)"
            strokeOpacity="0.18"
            strokeWidth="1.8"
          />
          <line x1="35" y1="36" x2="62" y2="36" stroke="var(--ink-primary)" strokeOpacity="0.2" strokeWidth="2" />
          <line x1="35" y1="46" x2="54" y2="46" stroke="var(--ink-primary)" strokeOpacity="0.16" strokeWidth="2" />
          <circle
            cx="71"
            cy="52"
            r="17"
            fill="var(--bg-canvas)"
            stroke="var(--icon-accent)"
            strokeOpacity="0.72"
            strokeWidth="2.2"
          />
          <circle cx="71" cy="52" r="11" fill={`url(#${gradId})`} />
          <line x1="83.5" y1="64.5" x2="95" y2="76" stroke="var(--icon-accent)" strokeWidth="3" />
        </g>
      )}

      {kind === 'archive-box' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <rect
            x="26"
            y="24"
            width="68"
            height="15"
            rx="7.5"
            fill={`url(#${gradId})`}
            stroke="var(--icon-accent)"
            strokeOpacity="0.58"
            strokeWidth="1.9"
          />
          <path
            d="M31 39 H 89 V 66 C 89 72.6, 83.6 78, 77 78 H 43 C 36.4 78, 31 72.6, 31 66 Z"
            fill={`url(#${softId})`}
            stroke="var(--ink-primary)"
            strokeOpacity="0.3"
            strokeWidth="1.9"
          />
          <rect
            x="49"
            y="50"
            width="22"
            height="8"
            rx="4"
            fill="var(--bg-canvas)"
            stroke="var(--icon-accent)"
            strokeOpacity="0.65"
            strokeWidth="1.8"
          />
        </g>
      )}

      {kind === 'clean-trash' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M36 28 H 84" stroke="var(--ink-primary)" strokeOpacity="0.34" strokeWidth="2.1" />
          <path
            d="M49 28 V 23 C 49 20.2, 51.2 18, 54 18 H 66 C 68.8 18, 71 20.2, 71 23 V 28"
            stroke="var(--icon-accent)"
            strokeOpacity="0.65"
            strokeWidth="2"
          />
          <path
            d="M40 28 L 43 68 C 43.4 73.6, 48 78, 53.6 78 H 66.4 C 72 78, 76.6 73.6, 77 68 L 80 28"
            fill={`url(#${gradId})`}
            stroke="var(--ink-primary)"
            strokeOpacity="0.3"
            strokeWidth="2"
          />
          <path
            d="M60 44 L 62.2 49.8 L 68 52 L 62.2 54.2 L 60 60 L 57.8 54.2 L 52 52 L 57.8 49.8 Z"
            fill="var(--icon-accent)"
            fillOpacity="0.55"
          />
        </g>
      )}

      {kind === 'calm-horizon' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M36 58 A 24 24 0 0 1 84 58 Z"
            fill={`url(#${gradId})`}
            stroke="var(--icon-accent)"
            strokeOpacity="0.6"
            strokeWidth="2"
          />
          <line x1="20" y1="58" x2="100" y2="58" stroke="var(--ink-primary)" strokeOpacity="0.28" strokeWidth="2" />
          <path
            d="M28 68 C 42 63, 54 73, 68 68 C 80 64, 88 70, 94 68"
            stroke="var(--icon-accent)"
            strokeOpacity="0.5"
            strokeWidth="2"
          />
          <line x1="60" y1="22" x2="60" y2="27" stroke="var(--icon-accent)" strokeOpacity="0.55" strokeWidth="2" />
          <line x1="35" y1="32" x2="39" y2="36" stroke="var(--icon-accent)" strokeOpacity="0.45" strokeWidth="2" />
          <line x1="85" y1="32" x2="81" y2="36" stroke="var(--icon-accent)" strokeOpacity="0.45" strokeWidth="2" />
        </g>
      )}
    </svg>
  );
}
